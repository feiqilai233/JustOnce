"""Locate an exact name and add an approved vector outline to a PDF copy."""
import base64
from functools import lru_cache
from threading import Lock
import re
import subprocess
import tempfile
import unicodedata
from datetime import date
from pathlib import Path

import pymupdf as pdf

from formfill import FormError, decode_file


DATE = re.compile(r'(?<!\d)(20\d{2})年(\d{1,2})月(?:(\d{1,2})[日号目])?')
END = re.compile(r'(?:至|到|[-—–~～]+)(?:(20\d{2})年)?(?:(\d{1,2})月)?(\d{1,2})[日号目]')
SUFFIX = re.compile(r'(?:参加活动|活动参与|参加|参与|参会|参赛|观众|活动)?证明(?:书)?$')


def read_date(text):
    text = re.sub(r'(?<!\d)(20\d{2})[./-](\d{1,2})[./-](\d{1,2})(?!\d)',r'\1年\2月\3日',text)
    text = re.sub(r'(?<=月)(\d{1,2})上日',r'\1日',text)
    candidates = []
    consumed = 0
    for match in DATE.finditer(text):
        if match.start() < consumed:
            continue
        before, after = text[max(0,match.start()-14):match.start()], text[match.end():]
        if re.search(r'(?:落款|发布日期|打印时间|开具日期|签发|截止|公示日期|出具日期|制表日期)[:为]?$',
                     before) or after.startswith('份名单'):
            continue
        year, month, day = match.groups()
        try:
            start = date(int(year),int(month),int(day or 1))
        except ValueError:
            continue
        value = f'{start.year}年{start.month}月'
        if day:
            value += f'{start.day}日'
        elif after[:1].isdigit():
            continue
        tail = END.match(after) if day else None
        if tail:
            consumed = match.end() + tail.end()
            try:
                end = date(int(tail[1] or year),int(tail[2] or month),int(tail[3]))
            except ValueError:
                continue
            if end < start:
                continue
            value += '-' + (f'{end.year}年' if end.year != start.year else '') + f'{end.month}月{end.day}日'
        score = 4 if re.search(r'(?:活动|举办|比赛|参赛|会议)(?:日期|时间)[:为]?$',before) else 0
        if before.endswith(('于','时间:','日期:')) or re.search('举办|参加|参与|作为观众|开展',after[:16]):
            score += 2
        uncertain = bool(day and not tail and re.match(r'至|到|[-—~]|.{1,13}月\d{1,2}[日号]',after))
        candidates.append((score,value,uncertain))
    if not candidates:
        return '', ''
    highest = max(item[0] for item in candidates)
    best = [(value, uncertain) for score,value,uncertain in candidates if score == highest]
    if len({value for value, uncertain in best}) > 1:
        return '', '有多个日期，请确认活动时间。'
    return best[0][0], '结束日期不清，请补全时间段。' if best[0][1] else ''


def read_title(lines):
    def clean(value):
        value = SUFFIX.sub('',value.strip(' :|_。')).replace('活动活动','活动')
        value = re.sub(r'^(?:20)?\d{2}[-—](?:20)?\d{2}学年','',value)
        value = re.sub(r'(?<=[赛会])活动$', '', value)
        if not 3 <= len(value) <= 75 or re.search(r'综合测评|综测证明|同学|学生名单|扫描全能王|名单如下|学号|身份证|[|]|\d{8}',value):
            return ''
        return value if re.search(r'[\u4e00-\u9fff]{2}',value) else ''

    for line in lines:
        label = re.match(r'^(?:活动名(?:称)?|活动主题|会议名称|赛事名称|比赛名称|项目名称)[:：](.+)',line)
        if label:
            return clean(re.split(r'[,;]|(?:活动)?(?:日期|时间|地点):',label[1])[0])
    text = ''.join(lines)
    body = re.search(r'(?:举办|组织|开展|开设|承办)的(.{3,70}?)(?=[,。;](?:具体|特此|名单|现|共)|。|具体名单)',text)
    detail = clean(body[1]) if body else ''
    for index, line in enumerate(lines[:4]):
        if not SUFFIX.search(line) or line.startswith(('兹','特此','效证明')):
            continue
        heading = clean(line)
        if heading and len(heading) <= 8 and index:
            quoted = re.search(r'“([^”]+)”',lines[index-1])
            if quoted:
                return '“'+quoted[1]+'”'+re.sub(r'^[A-Za-z]+','',heading)
        if detail and (not heading or heading in detail):
            return detail
        if heading:
            return heading
    if detail:
        return detail
    for line in lines[:3]:
        if re.search(r'(?:赛|讲座|讲坛|论坛|活动|宣讲会|答辩会|培训|志愿服务|会议)$',line):
            return clean(line)
    return ''


def header_info(page, engine, repeat=False):
    clip = page.rect * page.derotation_matrix
    clip.y1 = clip.y0 + clip.height * (.155 if repeat else .245)
    text = page.get_text(clip=clip,sort=True)
    scanned = not re.search(r'[\u4e00-\u9fff]{4}',text)
    if scanned:
        if not Path(engine).is_file():
            return dict(message='本机未检测到中文 OCR，请手填。')
        scale = min(1500/clip.width,1100/clip.height)
        image = page.get_pixmap(matrix=pdf.Matrix(scale,scale),clip=clip,
                                colorspace=pdf.csGRAY if repeat else pdf.csRGB)
        gray = image if repeat else pdf.Pixmap(pdf.csGRAY,image.width,image.height,image.samples[::3],False)
        try:
            result = subprocess.run([engine,'stdin','stdout','-l','chi_sim','--psm','6'],
                                    input=gray.tobytes('png'),capture_output=True,timeout=12)
        except (OSError,subprocess.TimeoutExpired):
            return dict(message='顶部识别超时或不可用，请手填。')
        text = result.stdout.decode('utf8','replace')
    lines = []
    for raw in unicodedata.normalize('NFKC',text).splitlines():
        line = re.sub(r'\s','',raw).replace('Al校园','AI校园').replace('Al智','AI智')
        line = re.sub(r'“([^”"]+)"',r'“\1”',line)
        if re.search(r'学号.*姓名|姓名.*学号|\d{9,}',line):
            break
        if line and '扫描全能王' not in line:
            lines.append(line)
    if scanned and not repeat:
        try:
            with ocr_lock:
                reader=local_reader()
                if reader:
                    rows,_=reader(image.tobytes('png'))
                    extra=[''.join(unicodedata.normalize('NFKC',word).split()) for _,word,score in rows or [] if float(score)>.5]
                    if extra and (read_date(''.join(extra))[0] or not lines):
                        lines=extra
        except (RuntimeError, ValueError, OSError, ImportError):
            pass
    when, message = read_date(''.join(lines[:20]))
    title = read_title(lines[:9]).replace('笔黑','笔墨').replace(',','，')
    notice=re.search(r'关于公布(?:20\d{2}年)?(.{3,70}?)结果的通知',''.join(lines))
    if notice:title=notice[1]
    if not repeat and when and message and page.parent.page_count > 1:
        doc = page.parent
        for index in range(len(doc)-1,max(0,len(doc)-3),-1):
            other = header_info(doc[index],engine,True)
            if (title and other.get('title') == title and other.get('date','').startswith(when+'-')
                    and not other['message']):
                return dict(date=other['date'],title=title,message='请核对结束日期。',
                            source=f'首页与第 {index+1} 页顶部')
    return dict(date=when, title=title, message=message,
                source='首页顶部 OCR' if scanned else '首页顶部文字')


def locate(parts, name, area):
    text, boxes = '', []
    for word, box in parts:
        clean = ''.join(unicodedata.normalize('NFKC', word).split())
        text += clean
        boxes.extend([box] * len(clean))
    start = text.find(name)
    if start < 0:
        return None
    rect = pdf.Rect()
    for part in boxes[start:start + len(name)]:
        rect |= part
    if rect.is_empty:
        return None
    rect = (rect + (-rect.width*.14, -rect.height*.18, rect.width*.14, rect.height*.18)) & area
    return [rect.x0/area.width, rect.y0/area.height, rect.x1/area.width, rect.y1/area.height]


def search_text(page, name):
    for block in page.get_text('rawdict', flags=0)['blocks']:
        for line in block['lines']:
            parts = [(char['c'], pdf.Rect(char['bbox']) * page.rotation_matrix)
                     for span in line['spans'] for char in span['chars']]
            match = locate(parts, name, page.rect)
            if match:
                return match


ocr_lock = Lock()


@lru_cache(maxsize=1)
def local_reader():
    try:
        from rapidocr_onnxruntime import RapidOCR
        return RapidOCR()
    except (ImportError, RuntimeError, OSError, ValueError):
        return None


def search_neural(page, name):
    with ocr_lock:
        reader = local_reader()
        if reader is None:
            return None
        scale = min(1150/page.rect.width, 1700/page.rect.height)
        image = page.get_pixmap(matrix=pdf.Matrix(scale,scale))
        import numpy as np
        rgb = np.frombuffer(image.samples,dtype=np.uint8).reshape(image.height,image.width,3)
        results, _ = reader(rgb[:,:,::-1].copy())
    area = pdf.Rect(image.irect)
    pieces = []
    for corners, word, confidence in results or []:
        if float(confidence) < .5:
            continue
        xs, ys = zip(*corners)
        bounds = pdf.Rect(min(xs),min(ys),max(xs),max(ys))
        clean = ''.join(unicodedata.normalize('NFKC',word).split())
        if clean == name:
            return locate([(clean,bounds)], name, area)
        if name in clean:
            weights = [1 if ord(char)>127 else .55 for char in clean]
            step = bounds.width/sum(weights)
            start = clean.index(name)
            left = bounds.x0 + sum(weights[:start])*step
            pieces.append((name,pdf.Rect(left,bounds.y0,left+sum(weights[start:start+len(name)])*step,bounds.y1)))
        elif clean and clean in name:
            pieces.append((clean,bounds))
    for index,(word,rect) in enumerate(pieces):
        if word == name:
            return locate([(name,rect)],name,area)
        run = [(word,rect)]
        for token,other in pieces[index+1:index+len(name)]:
            previous = run[-1][1]
            if abs(previous.y0-other.y0) > previous.height*.55 or not -previous.height*.3 <= other.x0-previous.x1 <= previous.height:
                break
            run.append((token,other))
            match = locate(run,name,area)
            if match:
                return match


def visual_search(page, name, engine):
    try:
        result = search_neural(page,name)
        if result:
            return result, '中文 OCR'
    except Exception:
        pass
    scale = min(2000/page.rect.width,2800/page.rect.height)
    image = page.get_pixmap(matrix=pdf.Matrix(scale,scale))
    return search_scan(image,name,engine), 'Tesseract'


def search_scan(image, name, engine):
    if not Path(engine).exists():
        return None
    try:
        result = subprocess.run([engine,'stdin','stdout','-l','chi_sim+eng','--psm','6','tsv'],
                                input=image.tobytes('png'), capture_output=True, timeout=35)
    except (OSError, subprocess.TimeoutExpired):
        return None
    lines = {}
    for line in result.stdout.decode('utf8', 'replace').splitlines():
        fields = line.split('\t')
        if len(fields) == 12 and fields[0] == '5':
            left, top, width, height = map(int,fields[6:10])
            lines.setdefault(tuple(fields[1:5]), []).append(
                (fields[-1],pdf.Rect(left,top,left+width,top+height)))
    for parts in lines.values():
        match = locate(parts, name, pdf.Rect(image.irect))
        if match:
            return match


def signed_copy(source, index, box, rectangle=False):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / 'copy.pdf'
        path.write_bytes(source)
        with pdf.open(path) as signed:
            if not signed.can_save_incrementally():
                raise FormError('此文件不能追加批注，请保留原件。')
            page = signed[index]
            circle = page.add_rect_annot(box) if rectangle else page.add_circle_annot(box)
            circle.set_colors(stroke=(1,0,0))
            circle.set_border(width=min(box.width,box.height)*.07)
            circle.set_flags(pdf.PDF_ANNOT_IS_PRINT)
            circle.update()
            signed.saveIncr()
        return path.read_bytes()


def handle(payload, save, engine):
    source = decode_file(payload)
    kind = payload['kind']
    if kind not in ('pdf','png','jpg','jpeg'):
        raise FormError('请选择 PDF、PNG 或 JPG。')
    if kind != 'pdf':
        from PIL import Image
        from io import BytesIO
        with Image.open(BytesIO(source)) as image:
            if image.width*image.height > 32000000 or image.format not in ('JPEG','PNG'):
                raise FormError('请使用不超过 3200 万像素的照片。')
        source = pdf.open(stream=source,filetype=kind).convert_to_pdf()
    with pdf.open(stream=source,filetype='pdf') as doc:
        if doc.needs_pass:
            raise FormError('不处理加密的 PDF。')
        signed = doc.get_sigflags() > 0
        if len(doc) > 300:
            raise FormError('最多支持 300 页，请先分拆文件。')
        index = int(payload['page']) - 1
        if not 0 <= index < len(doc):
            raise FormError('页码超出范围。')
        page = doc[index]
        if save:
            left,top,right,bottom = map(float,payload['box'])
            if payload.get('reviewed') is not True or not (0 <= left < right <= 1 and 0 <= top < bottom <= 1):
                raise FormError('请核对标注。')
            width,height = page.rect.width,page.rect.height
            box = pdf.Rect(left*width,top*height,right*width,bottom*height) * page.derotation_matrix
            if signed:
                return signed_copy(source,index,box,payload.get('shape')=='rect')
            draw = page.draw_rect if payload.get('shape')=='rect' else page.draw_oval
            draw(box, color=(1,0,0), width=min(box.width,box.height)*.073, overlay=True)
            return doc.tobytes(deflate=True)
        name = ''.join(unicodedata.normalize('NFKC',payload.get('name','')).split())
        box = None
        method = ''
        info = header_info(doc[0],engine) if payload.get('header') else {}
        if name:
            if not payload.get('continuation'):
                for offset in range(len(doc)):
                    candidate = doc[(index+offset)%len(doc)]
                    box = search_text(candidate,name)
                    if box:
                        page,method = candidate,'文字'
                        break
            if not box:
                for number in range(index,len(doc)):
                    candidate = doc[number]
                    if not payload.get('deep') and candidate.get_text().strip() and not candidate.get_images():
                        continue
                    page = candidate
                    box,method = visual_search(page,name,engine)
                    if not box and number+1 < len(doc):
                        return dict(total=len(doc),page=number+1,nextPage=number+2,header=info)
                    break
        result = dict(total=len(doc),page=page.number+1,box=box,signed=signed,header=info,method=method)
        if not payload.get('scanOnly'):
            scale = min(2300/page.rect.width,2900/page.rect.height)
            image = page.get_pixmap(matrix=pdf.Matrix(scale,scale))
            result['image'] = base64.b64encode(image.tobytes('jpeg',jpg_quality=91)).decode('ascii')
        return result

