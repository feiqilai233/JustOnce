(() => {
  const get = id => document.getElementById(id);
  const canvas = get('paper');
  const context = canvas.getContext('2d');
  const name = get('ownName');
  const date = get('activityDate');
  const title = get('activityName');
  const approved = get('checkedProof');
  const download = get('saveProof');
  const note = text => get('proofNote').textContent = text;
  let source, picture, box, anchor;
  let page = 1, total = 1, busy = false;
  const filename = () => (date.value.trim()+'+'+title.value.trim()).replace(/[\\/:*?"<>|]/g,'-')+'.pdf';
  function refresh(reset = true) {
    if (reset) approved.checked = false;
    download.disabled = busy || !approved.checked || !box || !title.value.trim() || !date.value.trim();
    get('saveAs').textContent = title.value.trim() && date.value.trim() ? filename() : '';
    get('prevProof').disabled = busy || page <= 1;
    get('nextProof').disabled = busy || page >= total;
    get('pageProof').disabled = busy || total === 1;
    get('findName').disabled = busy || !source;
    get('certificate').disabled = busy;
    get('eraseBox').disabled = busy || !box;
    get('pageProof').value = page;
    get('totalProof').textContent = '/ '+total;
  }
  function paint() {
    if (!picture) return;
    context.drawImage(picture,0,0);
    if (!box) return;
    const [left,top,right,bottom] = box;
    const width = (right-left)*canvas.width, height = (bottom-top)*canvas.height;
    context.strokeStyle = '#ff0000';
    context.lineWidth = Math.min(width,height)*.073;
    context.beginPath();
    context.ellipse(left*canvas.width+width/2,top*canvas.height+height/2,width/2,height/2,0,0,2*Math.PI);
    context.stroke();
  }
  async function load(number,find=false,header=false) {
    if (busy || !source) return;
    busy = true;
    box = picture = anchor = null;
    canvas.hidden = true;
    refresh();
    note(header ? '正在识别首页顶部…' : find ? '正在查找，请稍候…' : '正在读取…');
    try {
      const result = await post('proof',{...source,page:number,name:find ? name.value : '',header});
      if (header) {
        const info = result.header;
        const found = [];
        if (info.date && !date.value) {
          date.value = info.date;
          found.push('时间');
        }
        if (info.title && !title.value) {
          title.value = info.title;
          found.push('名称');
        }
        const hints = [];
        if (found.length) hints.push(info.source + '：已填' + found.join('和') + '，请核对。');
        if (info.message) hints.push(info.message);
        if (!date.value) hints.push('未找到明确的活动时间，请手填。');
        if (!title.value) hints.push('未找到明确的活动名称，请手填。');
        get('headerHint').textContent = hints.join(' ');
      }
      const image = new Image();
      image.src = 'data:image/jpeg;base64,' + result.image;
      await image.decode();
      picture = image;
      page = result.page;
      total = result.total;
      box = result.box;
      canvas.width = picture.width;
      canvas.height = picture.height;
      canvas.hidden = false;
      paint();
      note((box ? '找到候选位置，请确认姓名和学号。' : find ? '未匹配到姓名，请换页或手动画圈。' : '可在预览上拖框圈名。') +
        (result.signed ? ' 此文件有签名，副本仅追加批注，验签请使用原件。' : ''));
    } catch (error) { note(error.message); }
    finally { busy = false; refresh(); }
  }
  get('certificate').onchange = async event => {
    const file = event.target.files[0];
    if (!file || busy) return;
    event.target.value = '';
    source = picture = box = null;
    canvas.hidden = true;
    page = total = 1;
    date.value = '';
    title.value = '';
    get('headerHint').textContent = '正在读取证明顶部…';
    refresh();
    try {
      source = {kind:suffix(file),raw:await encode(file)};
      await load(1,Boolean(name.value.trim()),true);
    } catch (error) {note(error.message);}
    finally {
      if (!picture) get('headerHint').textContent = '';
    }
  };
  get('findName').onclick = () => name.value.trim() ? load(page,true) : note('请输入姓名。');
  get('pageProof').onchange = event => load(Math.max(1,Math.min(total,parseInt(event.target.value,10)||1)));
  get('prevProof').onclick = () => load(page-1);
  get('nextProof').onclick = () => load(page+1);
  get('eraseBox').onclick = () => {box = null;paint();refresh();};
  for (const field of [title,date]) field.oninput = () => refresh();
  name.oninput = get('eraseBox').onclick;
  approved.onchange = () => refresh(false);
  function point(event) {
    const bounds = canvas.getBoundingClientRect();
    return [(event.clientX-bounds.left)/bounds.width,(event.clientY-bounds.top)/bounds.height]
      .map(value => Math.max(0,Math.min(1,value)));
  }
  canvas.onpointerdown = event => {
    if (busy) return;
    anchor = point(event);
    canvas.setPointerCapture(event.pointerId);
    refresh();
  };
  canvas.onpointermove = event => {
    if (!anchor) return;
    const [left,top] = anchor, [right,bottom] = point(event);
    box = [Math.min(left,right),Math.min(top,bottom),Math.max(left,right),Math.max(top,bottom)];
    paint();
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    anchor = null;
    if (box && (box[2]-box[0]<.005 || box[3]-box[1]<.003)) box = null;
    paint();
    refresh();
  };
  download.onclick = async () => {
    if (download.disabled) return;
    busy = true;
    const savedName = filename();
    refresh();
    try {
      const blob = await post('mark',{...source,page,box,reviewed:true},true);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = savedName;
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      note('已生成完整副本，红圈在第 '+page+' 页。');
    } catch (error) { note(error.message); }
    finally {busy = false;refresh();}
  };
  refresh();
})();
