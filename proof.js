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
  const list = get('proofList');
  const viewport = get('paperView');
  let queue = [], active, picture, box, anchor, debounce;
  let revisionProof = 0, displayId = 0, running = false, saving = false;
  const payload = async item => ({kind:suffix(item.file),raw:await encode(item.file)});
  const filename = () => (date.value.trim()+'+'+title.value.trim()).replace(/[\\/:*?"<>|]/g,'-')+'.pdf';
  function progress() {
    get('progressProof').textContent = queue.length ? '共 '+queue.length+' 份 · 已标注 '+queue.filter(item=>item.box).length+' · 已下载 '+queue.filter(item=>item.saved).length+' · 待处理 '+queue.filter(item=>item.pending).length : '可多选或拖入，最多 200 份，每份 ≤ 10 MB';
    list.hidden = !queue.length;
    queue.forEach((item,index)=>{
      const label = item.saved ? '已下载' : item.box ? '已标注 p.'+item.page : item.state;
      const option = list.options[index];
      option.textContent = label+' · '+item.file.name;
      option.title = item.file.webkitRelativePath || item.file.name;
    });
    list.selectedIndex = queue.indexOf(active);
  }
  function refresh(reset=true) {
    if (reset) approved.checked=false;
    const ready = active && picture && !saving;
    download.disabled = !ready || !approved.checked || !box || !date.value.trim() || !title.value.trim();
    get('saveAs').textContent = title.value.trim() && date.value.trim() ? filename() : '';
    get('prevProof').disabled = !ready || active.page<=1;
    get('nextProof').disabled = !ready || active.page>=active.total;
    get('pageProof').disabled = !ready || active.total===1;
    get('pageProof').value = active?.page || 1;
    get('totalProof').textContent = '/ '+(active?.total || 1);
    get('findName').disabled = !active || !name.value.trim() || saving;
    get('nextFile').disabled = queue.length<2 || saving;
    get('eraseBox').disabled = get('focusName').disabled = !ready || !box;
    get('fitPage').disabled = !ready;
    approved.disabled = !ready || !box;
    list.disabled = name.disabled = date.disabled = title.disabled = get('clearProof').disabled = saving;
    progress();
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
    if(get('shape').value==='rect') context.rect(left*canvas.width,top*canvas.height,width,height);
    else context.ellipse(left*canvas.width+width/2,top*canvas.height+height/2,width/2,height/2,0,0,2*Math.PI);
    context.stroke();
  }
  function center() {
    if (!picture || !box) return;
    const available = viewport.clientWidth;
    const width = Math.max(available,Math.min(available*4,140/(box[2]-box[0])));
    canvas.style.width = width+'px';
    viewport.scrollLeft = (box[0]+box[2])*canvas.clientWidth/2-available/2;
    viewport.scrollTop = (box[1]+box[3])*canvas.clientHeight/2-viewport.clientHeight/2;
    if (viewport.getBoundingClientRect().bottom>innerHeight || viewport.getBoundingClientRect().top<0)
      viewport.scrollIntoView({block:'center'});
  }
  function details(item) {
    get('shape').value=item.shape||'oval';
    date.value=item.date;
    title.value=item.title;
    get('headerHint').textContent=item.hint || '自动读取首页，可手动修正。';
  }
  async function display(item) {
    const stamp=++displayId;
    active=item;
    picture=box=anchor=null;
    canvas.hidden=true;
    canvas.style.width='100%';
    viewport.scrollTop=viewport.scrollLeft=0;
    details(item);
    refresh();
    note(item.state);
    try {
      const result=await post('proof',{...await payload(item),page:item.page});
      const image=new Image();
      image.src='data:image/jpeg;base64,'+result.image;
      await image.decode();
      if (stamp!==displayId) return;
      picture=image;
      item.total=result.total;
      box=item.box;
      canvas.width=image.width;
      canvas.height=image.height;
      canvas.hidden=false;
      paint();
      if (box) center();
      note((box ? '第 '+item.page+' 页已标注，请核对姓名和学号。' : item.state)+(result.signed?' 有数字签名，验签请使用原件。':''));
    } catch(error) {
      if (stamp===displayId) note(error.message);
    } finally {if(stamp===displayId) refresh();}
  }
  async function work() {
    if (running) return;
    running=true;
    try {
      while (queue.some(item=>item.pending)) {
        const item=active?.pending ? active : queue.find(entry=>entry.pending);
        const version=item.version;
        const query=name.value.trim();
        try {
          const source=await payload(item);
          let current=1;
          while (item.version===version && item.pending) {
            item.state=query ? '搜索第 '+current+' 页…' : '读取首页…';
            if (item===active) note(item.state+' 正在本机识别，请稍候。');
            progress();
            const result=await post('proof',{...source,page:current,name:query,header:!item.header,
              scanOnly:true,continuation:current>1,deep:item.deep});
            if (version!==item.version || !item.pending) break;
            if (!item.header) {
              item.header=true;
              const info=result.header;
              if (!item.dateEdited) item.date=info.date || '';
              if (!item.titleEdited) item.title=info.title || '';
              item.hint=[info.source,info.message,!item.date?'请核对活动时间':'',!item.title?'请核对活动名称':''].filter(Boolean).join(' · ');
              if (item===active) details(item);
            }
            item.total=result.total;
            if (result.nextPage) {current=result.nextPage;continue;}
            item.pending=false;
            item.box=result.box;
            item.page=result.box ? result.page : 1;
            item.state=result.box ? '已定位' : query ? '未匹配，请深搜或手动框选' : '输入姓名自动查找';
            if (active===item) await display(item);
          }
        } catch(error) {
          if (version!==item.version) continue;
          item.pending=false;
          item.state=error.message;
          if (active===item) note(item.state);
        }
        refresh(false);
      }
    } finally {running=false;}
  }
  function invalidate(item) {
    item.version=++revisionProof;
    item.pending=false;
    item.saved=false;
    item.box=null;
  }
  function search(items,deep=false) {
    for (const item of items) {
      invalidate(item);
      item.page=1;
      item.deep=deep;
      if(deep)item.header=false;
      item.pending=true;
      item.state='排队中';
    }
    if (active && items.includes(active)) display(active);
    else refresh(false);
    work();
  }
  function enqueue(event) {
    const files=[...event.target.files];
    event.target.value='';
    const valid=files.filter(file=>['pdf','jpg','jpeg','png'].includes(suffix(file)) && file.size<=10485760);
    if (valid.length+queue.length>200) return note('超过 200 份，本批未加入。请先清空队列。');
    const added=valid.map(file=>({file,shape:get('shape').value,date:'',title:'',page:1,total:1,state:'排队中'}));
    queue.push(...added);
    for (const item of added) list.add(new Option(item.file.name));
    if (!active) active=queue[0];
    if (added.length) {clearTimeout(debounce);search(queue.filter(item=>added.includes(item)||item.state==='等待姓名'));}
    if (files.length!==valid.length) alert('已跳过 '+(files.length-valid.length)+' 份不支持的文件或超过 10 MB 的证明。');
  }
  get('certificate').onchange=get('proofFolder').onchange=enqueue;
  get('proofFolderButton').onclick=()=>get('proofFolder').click();
  get('clearProof').onclick=()=>{
    if (queue.length && !confirm('清空队列和未下载的标注？原件不受影响。')) return;
    for (const item of queue) invalidate(item);
    ++displayId;
    queue=[];
    list.replaceChildren();
    active=picture=box=anchor=null;
    date.value=title.value='';if(!remember.checked)name.value='';
    canvas.hidden=true;
    note('');
    get('headerHint').textContent='';
    refresh();
  };
  list.onchange=()=>display(queue[list.selectedIndex]);
  get('nextFile').onclick=()=>display(queue[(queue.indexOf(active)+1)%queue.length]);
  get('focusName').onclick=center;
  get('fitPage').onclick=()=>{canvas.style.width='100%';viewport.scrollTop=0;};
  get('findName').onclick=()=>{clearTimeout(debounce);search([active],true);};
  function turn(number) {
    active.page=Math.max(1,Math.min(active.total,number));
    invalidate(active);
    active.state='请手动框选或重新深搜';
    display(active);
  }
  get('pageProof').onchange=event=>turn(Number.parseInt(event.target.value,10)||1);
  get('prevProof').onclick=()=>turn(active.page-1);
  get('nextProof').onclick=()=>turn(active.page+1);
  get('eraseBox').onclick=()=>{
    invalidate(active);
    active.state='待框选';
    note(active.state);
    box=null;paint();refresh();
  };
  for (const [field,key] of [[date,'date'],[title,'title']]) field.oninput=()=>{
    if (active) {active[key]=field.value; active[key+'Edited']=true; active.saved=false;}
    refresh();
  };
  const remember=get('rememberName');
  try{
    name.value=localStorage.getItem('justonce.proof.name')||'';
    remember.checked=Boolean(name.value);
  }catch{}
  function persistName(){
    try{
      if(remember.checked&&name.value.trim())localStorage.setItem('justonce.proof.name',name.value.trim());
      else localStorage.removeItem('justonce.proof.name');
    }catch{remember.checked=false;note('浏览器未允许保存姓名。')}
  }
  remember.onchange=persistName;
  name.oninput=()=>{
    persistName();
    clearTimeout(debounce);
    for (const item of queue) {invalidate(item);item.state='等待姓名';}
    ++displayId;
    box=anchor=null;
    paint();refresh();
    debounce=setTimeout(()=>search(queue),600);
  };
  get('shape').onchange=()=>{if(active){active.shape=get('shape').value;active.saved=false;}paint();refresh()};
  approved.onchange=()=>refresh(false);
  function point(event) {
    const bounds = canvas.getBoundingClientRect();
    return [(event.clientX-bounds.left)/bounds.width,(event.clientY-bounds.top)/bounds.height]
      .map(value => Math.max(0,Math.min(1,value)));
  }
  canvas.onpointerdown = event => {
    if (!active || saving || !picture) return;
    invalidate(active);
    active.state='手动标注';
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
    active.box=box;
    note(box ? "已手动圈名，请核对。" : "请拖动框选姓名");
    paint();
    refresh();
  };
  download.onclick = async () => {
    if (download.disabled) return;
    saving = true;
    const savedName = filename();
    refresh();
    try {
      const blob = await post('mark',{...await payload(active),page:active.page,box,shape:get('shape').value,reviewed:true},true);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = savedName;
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      active.saved=true;
      note('已生成完整副本，标注在第 '+active.page+' 页。');
    } catch (error) { note(error.message); }
    finally {saving = false;refresh();}
  };
  refresh();
})();
