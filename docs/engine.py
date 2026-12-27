import os, re, json, base64, unicodedata, templates, formfill, universal, materials, docgen
from datetime import date
from io import BytesIO
TESSERACT = ''
def parse_excel(data: bytes):
    """读取第一个 sheet，把每行单元格拼成制表符文本。"""
    try:
        import openpyxl
    except ImportError:
        return None
    try:
        wb = openpyxl.load_workbook(BytesIO(data), data_only=True)
        ws = wb.active
        lines = []
        for row in ws.iter_rows(values_only=True):
            cells = [("" if c is None else str(c).strip()) for c in row]
            if any(cells):
                lines.append("\t".join(cells).rstrip("\t"))
        return "\n".join(lines)
    except Exception:
        return None


# ---------------- 业务 ----------------
def analyze(payload):
    """统一入口：接收文本/文件，返回识别出的模板、字段、结构化数据。"""
    text = payload.get("text", "") or ""
    ocr_used = payload.get("source") == "ocr"
    excel_used = False
    source = payload.get("source", "text")
    if source == 'roster':
        people = payload.get('people')
        if not isinstance(people, list) or not people or not all(
            isinstance(pair, list) and len(pair) == 2 and all(isinstance(value, str) for value in pair)
            for pair in people
        ):
            return {'ok': False, 'error': '请重新选择本次成员。'}
        text = '\n'.join(' '.join(pair) for pair in people)

    if source in ("image", "file"):
        raw = payload.get("raw", "")
        mime = payload.get("mime", "")
        try:
            data = base64.b64decode(raw)
        except Exception:
            data = b""
        if data:
            if source == "image" or mime.startswith("image/"):
                t = ocr_image_bytes(data)
                if t:
                    text = t
                    ocr_used = True
            else:
                # 尝试 Excel，失败则当普通文本
                t = parse_excel(data)
                if t:
                    text = t
                    excel_used = True
                else:
                    try:
                        text = data.decode("utf-8")
                    except Exception:
                        text = ""

    if not text.strip():
        return {"ok": False, "error": "没有可识别的文本内容"}

    force = 'normal' if source == 'roster' else payload.get("forceTpl", "")
    if force and templates.get_template(force):
        tpl_id = force
        score = None
        scores = {}
    else:
        tpl_id, score, scores = templates.recognize(text)
    tpl = templates.get_template(tpl_id)
    cfg = templates.extract_fields(text, tpl_id)
    parse_fn = templates.PARSE_FUNCS.get(tpl_id)
    parsed = {'people': people} if source == 'roster' else (parse_fn(text) if parse_fn else {})
    if ocr_used and tpl_id == 'normal' and any(sid for _, sid in parsed['people']):
        headings = re.compile(r'证明(?:书)?$|^(?:活动)?(?:时间|日期)(?=\d)|^(?:以下|具体|参与|参加|参赛).*名单[:：]?$|^(?:姓名学号|学号姓名)$')
        parsed['people'] = [[name, sid] for name, sid in parsed['people']
                            if sid or not headings.search(re.sub(r'\s+', '', name))]
    headers, rows = templates.flatten(tpl_id, parsed)
    cnt = templates.record_count(tpl_id, parsed)

    return {
        "ok": True,
        "tpl": tpl_id,
        "tplName": tpl["name"] if tpl else tpl_id,
        "score": score,
        "scores": scores,
        "ocrUsed": ocr_used,
        "excelUsed": excel_used,
        "cfg": cfg,
        "fields": tpl.get("fields", []) if tpl else [],
        "headers": headers,
        "rows": rows,
        "count": cnt,
        "parsed": parsed,  # 结构化数据，生成时原样回传
        "text": text,  # 回显，便于用户校对 OCR 结果
        "ocrAvailable": bool(TESSERACT and os.path.exists(TESSERACT)),
    }


def generate_doc(payload):
    tpl_id = payload.get("tpl", "normal")
    cfg = payload.get("cfg", {})
    data = payload.get("data", {})
    refs = payload.get("refs", [])
    add_ref = bool(payload.get("addRef", False))

    # 裁判数据注入 cfg，供 build_cert 使用
    cfg = dict(cfg)
    cfg["_add_ref"] = add_ref
    cfg["_refs"] = refs

    builder = docgen.BUILDERS.get(tpl_id)
    if not builder:
        return {"ok": False, "error": "未知模板：" + tpl_id}
    try:
        docx_bytes = builder(cfg, data)
    except Exception as e:
        return {"ok": False, "error": "生成失败：" + str(e)}

    fname = re.sub(r'[\\/:*?"<>|]', "", cfg.get("标题", "证明"))[:50] + ".docx"
    return {"ok": True, "bytes": base64.b64encode(docx_bytes).decode("ascii"), "fname": fname}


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



def dispatch(route,payload):
 if route=='templates':return [{key:tpl.get(key) for key in ['id','name','desc','inputHint','fields']} for tpl in templates.TEMPLATES]
 if route.startswith('demo.'):return universal.demo(route.split('.')[-1])
 if route.startswith('example.'):return formfill.example(route.split('.')[-1])
 if route=='material':return materials.extract(payload,None)
 if route=='match':return materials.match(payload)
 if route=='pack':return universal.batch(payload)
 if route in ('inspect','fill'):
  processor=universal.fill if payload.get('mode')=='general' else formfill.process
  return processor(payload,route=='fill')
 if route=='analyze':return dict(analyze(payload),ocrAvailable=True)
 if route=='preview':
  from docx import Document
  from docx.text.paragraph import Paragraph
  result=generate_doc(payload)
  if not result['ok']:raise ValueError(result['error'])
  document=Document(BytesIO(base64.b64decode(result['bytes'])))
  layout=[]
  for item in document.iter_inner_content():
   if isinstance(item,Paragraph):
    size=max([int(run.font.size.pt*1.9) for run in item.runs if run.font.size]+[21])
    layout.append(dict(text=item.text.strip(),size=size,center=item.alignment==1,page=bool(item._p.xpath('.//w:br[@w:type="page"]'))))
   else:
    for row in item.rows:layout.append(dict(cells=[cell.text for cell in row.cells]))
  return layout
 if route=='generate':return generate_doc(payload)
 if route=='header':
  lines=[''.join(unicodedata.normalize('NFKC',line).split()) for line in payload['lines'] if line.strip()]
  lines=[re.sub(r'2[Oo〇d](?=\d{2}年)','20',line).replace('曰','日') for line in lines]
  body=[]
  for line in lines[:32]:
   if re.search(r'学号.*姓名|姓名.*学号|\d{9,}',line) and body:break
   body.append(line)
  text=''.join(body)
  repaired=re.sub(r'(20(\d{2})年\d{1,2}月\d{1,2}[日号](?:至|到|[-—]))2(?:[Oo〇dD])?\2年(?=\d{1,2}月)',r'\1',text)
  when,message=read_date(repaired)
  if repaired!=text and '-' in when:message='结束年份识别不完整，按同年推测，请核对。'
  source='首页正文'
  if not when and not message:
   when,message=read_date(' '.join(lines[-6:]))
   if when:source='页尾日期';message='可能是落款日期，请核对。'
  title=read_title(body).replace(',', '，')
  notification=re.search(r'关于公布(?:20\d{2}年)?(.{3,70}?)结果的通知',text)
  if notification:title=notification[1]
  if not title:
   match=re.search(r'(?:参与|参加|举办|组织|开展)(?:了|的)?[“《]([^”》]{3,60})[”》]',text)
   if match:title=match[1]
  return dict(date=when,title=title,message=message,source=source)
 raise ValueError('无法处理该请求')

def invoke(route,raw):
 try:
  value=dispatch(route,json.loads(raw))
  if isinstance(value,bytes):return json.dumps(dict(binary=base64.b64encode(value).decode()))
  return json.dumps(dict(value=value))
 except Exception as exc:
  return json.dumps(dict(error=str(exc)[:250]))
