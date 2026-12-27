(() => {
const pending=new Map();
let worker,sequence=0,recognizer,ocrChain=Promise.resolve();
const bytes=raw=>Uint8Array.from(atob(raw),ch=>ch.charCodeAt(0));
const asset=file=>new URL('vendor/'+file,location.href).href;
function office(route,payload){
  if(window.parent!==window && parent.justOffice)return parent.justOffice(route,payload);
  if(!worker){
    worker=new Worker('worker.js?v=130');
    worker.onmessage=({data})=>{
      const waiter=pending.get(data.id);
      pending.delete(data.id);
      if(data.error)waiter.reject(Error(data.error));
      else waiter.resolve(data.binary?bytes(data.binary):data.value);
    };
    worker.onerror=()=>{for(const waiter of pending.values())waiter.reject(Error('处理组件加载失败，请刷新'));pending.clear();worker=null};
  }
  return new Promise((resolve,reject)=>{
    const id=++sequence;
    pending.set(id,{resolve,reject});
    worker.postMessage({id,route,raw:JSON.stringify(payload)});
  });
}
window.justOffice=office;
const libs={};
function script(file){
  return libs[file] ||= new Promise((resolve,reject)=>{
    const tag=document.createElement('script');
    tag.onload=resolve;tag.onerror=()=>reject(Error('组件未加载 '+file));
    tag.src=asset(file);document.head.append(tag);
  });
}
async function ocr(canvas){
  await script('tesseract.min.js');
  const run=ocrChain.then(async()=>{
    recognizer ||= Tesseract.createWorker('chi_sim',1,{workerPath:asset('worker.min.js'),corePath:asset('tesseract-core-lstm.wasm.js'),langPath:asset('').replace(/\/$/,''),workerBlobURL:false,cacheMethod:'none'});
    const reader=await recognizer;
    await reader.setParameters({tessedit_pageseg_mode:'6'});
    const {data}=await reader.recognize(canvas);
    return data.lines.map(line=>({text:line.text,boxes:line.words.flatMap(word=>word.symbols.map(s=>({text:s.text,x:s.bbox.x0,y:s.bbox.y0,w:s.bbox.x1-s.bbox.x0,h:s.bbox.y1-s.bbox.y0}))) }));
  });
  ocrChain=run.catch(()=>{recognizer=null});
  return run;
}
function paper(w,h){
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(w);canvas.height=Math.ceil(h);
  const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,w,h);
  return canvas;
}
async function openFile(input){
  if(input.kind==='pdf'){
    const lib=await import(asset('pdf.min.mjs'));
    lib.GlobalWorkerOptions.workerSrc=asset('pdf.worker.min.mjs');
    const pdf=await lib.getDocument({data:bytes(input.raw),isEvalSupported:false,useSystemFonts:true}).promise;
    return {total:pdf.numPages,close:()=>pdf.destroy(),async page(n){
      const page=await pdf.getPage(n);
      const view=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.min(2100/view.width,2800/view.height)});
      const text=await page.getTextContent();
      const lines=[];
      for(const item of text.items){
        if(!item.str)continue;
        const matrix=lib.Util.transform(viewport.transform,item.transform);
        const height=Math.hypot(matrix[2],matrix[3]);
        const box={text:item.str,x:matrix[4],y:matrix[5]-height*.9,w:item.width*viewport.scale,h:height*1.15};
        let line=lines.at(-1);
        if(!line||Math.abs(line.y-box.y)>height*.65){line={y:box.y,text:'',boxes:[]};lines.push(line)}
        line.text+=item.str;line.boxes.push(box);
      }
      return {lines,width:viewport.width,height:viewport.height,async draw(){
        const canvas=paper(viewport.width,viewport.height);
        await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;return canvas;
      }};
    }};
  }
  const bitmap=await createImageBitmap(new Blob([bytes(input.raw)]));
  const ratio=Math.min(2100/bitmap.width,2800/bitmap.height,2);
  const width=bitmap.width*ratio,height=bitmap.height*ratio;
  return {total:1,close:()=>bitmap.close(),page:()=>({lines:[],width,height,async draw(){
    const canvas=paper(width,height);canvas.getContext('2d').drawImage(bitmap,0,0,width,height);return canvas;
  }})};
}
function locate(lines,query,page){
  const name=query.normalize('NFKC').replace(/\s/g,'');
  if(!name)return null;
  for(const line of lines){
    const chars=[];
    for(const part of line.boxes){
      const text=Array.from(part.text.normalize('NFKC'));
      const step=part.w/text.length;
      text.forEach((letter,index)=>{if(letter.trim())chars.push({...part,letter,x:part.x+index*step,w:step})});
    }
    const start=chars.map(item=>item.letter).join('').indexOf(name);
    if(start<0)continue;
    const matched=chars.slice(start,start+name.length);
    if(matched.some((part,i)=>i&&part.x-matched[i-1].x-matched[i-1].w>part.h*1.8))continue;
    const left=Math.min(...matched.map(c=>c.x)),right=Math.max(...matched.map(c=>c.x+c.w));
    const top=Math.min(...matched.map(c=>c.y)),bottom=Math.max(...matched.map(c=>c.y+c.h));
    const pad=(bottom-top)*.28;
    return [Math.max(0,(left-pad)/page.width),Math.max(0,(top-pad)/page.height),Math.min(1,(right+pad)/page.width),Math.min(1,(bottom+pad)/page.height)];
  }
  return null;
}
function clearGrid(canvas){
  const ctx=canvas.getContext('2d'),{width,height}=canvas;
  const pixels=ctx.getImageData(0,0,width,height),data=pixels.data;
  for(const vertical of [false,true]){
    const outer=vertical?width:height,inner=vertical?height:width;
    for(let line=0;line<outer;line++){
      let start=0;
      for(let pos=0;pos<=inner;pos++){
        const offset=4*(vertical?pos*width+line:line*width+pos);
        if(pos<inner && data[offset]<185)continue;
        if(pos-start>inner*.05){
          for(let index=start;index<pos;index++){
            const addr=4*(vertical?index*width+line:line*width+index);
            data[addr]=data[addr+1]=data[addr+2]=255;
          }
        }
        start=pos+1;
      }
    }
  }
  ctx.putImageData(pixels,0,0);
  return canvas;
}
let vision,visionQueue=Promise.resolve();
function recognizePage(canvas){
  const task=visionQueue.then(async()=>{
    const bitmap=await createImageBitmap(canvas);
    vision ||= new Worker('vision.js');
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('中文识别超时')),100000);
      vision.onmessage=({data})=>{
        clearTimeout(timeout);
        if(data.error)reject(Error(data.error));else resolve(data.lines);
      };
      vision.onerror=()=>{clearTimeout(timeout);reject(Error('中文识别模块未加载'))};
      vision.postMessage(bitmap,[bitmap]);
    });
  });
  visionQueue=task.catch(()=>{vision?.terminate();vision=null});
  return task.catch(()=>ocr(clearGrid(canvas)));
}
async function scan(input){
  const file=await openFile(input);
  try{
    let box=null,number=input.page||1,header={},firstLines,firstCanvas;
    if(input.name&&!input.continuation){
      for(let n=1;n<=file.total;n++){
        const page=await file.page(n);
        box=locate(page.lines,input.name,page);
        if(box){number=n;break}
      }
    }
    if(input.header){
      try{
        const first=await file.page(1);
        const parse=lines=>office('header',{lines:lines.map(line=>line.text)});
        header=await parse(first.lines);
        if(!header.date&&file.total>1&&first.lines.some(line=>line.text.includes('通知'))){
          const next=await file.page(2);
          const candidate=await parse(next.lines);
          if(candidate.date)header.message='第 2 页疑似落款 '+candidate.date+'，请核对实际活动时间。';
        }
        if(!first.lines.length||(!box&&(!header.date||!header.title))||input.deep){
          firstCanvas=await first.draw();
          firstLines=await recognizePage(firstCanvas);
          const extra=await parse(firstLines);
          header={...extra,date:extra.date||header.date,title:extra.title||header.title};
        }
      }catch(error){header={message:'活动信息读取失败，姓名仍会继续查找。'}}
    }
    const page=await file.page(number);
    if(input.name&&!box){
      const canvas=firstCanvas||await page.draw();
      const lines=firstLines||await recognizePage(canvas);
      box=locate(lines,input.name,page);
      if(!box&&(input.deep||file.total===1)){
        const legacy=await ocr(clearGrid(canvas)).catch(()=>[]);
        box=locate(legacy,input.name,page);
      }
      if(!box&&number<file.total)return {header,total:file.total,nextPage:number+1};
    }
    const result={page:number,total:file.total,box,header};
    if(!input.scanOnly)result.image=(await page.draw()).toDataURL('image/jpeg',.92).split(',')[1];
    return result;
  }finally{await file.close()}
}
async function mark(input){
  if(!input.reviewed)throw Error('请先核对');
  await script('pdf-lib.min.js');
  const {PDFDocument,rgb}=PDFLib;
  let output;
  if(input.kind==='pdf'){
    output=await PDFDocument.load(bytes(input.raw));

  }else{
    const file=await openFile(input);
    const image=await (await file.page(1)).draw();file.close();
    output=await PDFDocument.create();
    const embedded=await output.embedJpg(image.toDataURL('image/jpeg',.96));
    output.addPage([image.width,image.height]).drawImage(embedded);
  }
  const page=output.getPage(input.page-1),crop=page.getCropBox();
  const [left,top,right,bottom]=input.box;
  const angle=(page.getRotation().angle+360)%360;
  const x=(left+right)/2,y=(top+bottom)/2;
  const [cx,cy]=({0:[x,1-y],90:[y,x],180:[1-x,y],270:[1-y,1-x]})[angle];
  const rx=crop.width*(angle%180?bottom-top:right-left)/2,ry=crop.height*(angle%180?right-left:bottom-top)/2;
  if(input.kind==='pdf' && output.getForm().getFields().some(field=>field instanceof PDFLib.PDFSignature)){
    const original=bytes(input.raw);
    const end=new TextDecoder('latin1').decode(original.slice(-4096));
    const previous=[...end.matchAll(/startxref\s+(\d+)/g)].at(-1)?.[1];
    if(!previous)throw Error('无法追加批注，请保留签名原件。');
    const {PDFName}=PDFLib,context=output.context;
    const x=crop.x+cx*crop.width,y=crop.y+cy*crop.height;
    const ref=context.nextRef(),id=page.ref.objectNumber,generation=page.ref.generationNumber;
    const annotations=page.node.Annots()?.clone(context)||context.obj([]);
    annotations.push(ref);
    page.node.set(PDFName.of('Annots'),annotations);
    const serialize=object=>{const data=new Uint8Array(object.sizeInBytes());object.copyBytesInto(data,0);return data};
    const encoder=new TextEncoder(),parts=[original,encoder.encode('\n')];
    const size=()=>parts.reduce((n,part)=>n+part.byteLength,0);
    const pad=value=>String(value).padStart(10,'0');
    const first=size();
    parts.push(encoder.encode(id+' '+generation+' obj\n'),serialize(page.node),encoder.encode('\nendobj\n'));
    const second=size();
    const annotation=context.obj({Type:'Annot',Subtype:input.shape==='rect'?'Square':'Circle',Rect:[x-rx,y-ry,x+rx,y+ry],C:[1,0,0],F:4,BS:{W:Math.min(rx,ry)*.15,S:'S'}});
    parts.push(encoder.encode(ref.objectNumber+' 0 obj\n'),serialize(annotation),encoder.encode('\nendobj\n'));
    const xref=size();
    parts.push(encoder.encode('xref\n'+id+' 1\n'+pad(first)+' '+String(generation).padStart(5,'0')+' n \n'+ref.objectNumber+' 1\n'+pad(second)+' 00000 n \ntrailer\n<< /Size '+(ref.objectNumber+1)+' /Root '+context.trailerInfo.Root+' /Prev '+previous+' >>\nstartxref\n'+xref+'\n%%EOF\n'));
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }
  if(input.shape==="rect")page.drawRectangle({x:crop.x+cx*crop.width-rx,y:crop.y+cy*crop.height-ry,width:2*rx,height:2*ry,borderWidth:Math.min(rx,ry)*.15,borderColor:rgb(1,0,0)});
  else page.drawEllipse({x:crop.x+cx*crop.width,y:crop.y+cy*crop.height,xScale:rx,yScale:ry,borderWidth:Math.min(rx,ry)*.15,borderColor:rgb(1,0,0)});
  return output.save();
}
function preview(input){
  const images=[];
  let canvas,context,y;
  function newPage(){
    if(canvas&&images.length<20)images.push(canvas.toDataURL().split(',')[1]);
    canvas=paper(992,1403);context=canvas.getContext('2d');y=110;
  }
  function line(value,size=23,center=false){
    context.font=size+'px Microsoft YaHei, sans-serif';
    let current='';
    const draw=()=>{
      if(y>1320){newPage();context.font=size+'px Microsoft YaHei, sans-serif'}
      context.fillStyle='#15152a';context.textAlign=center?'center':'left';context.fillText(current,center?496:90,y);y+=size*1.65;
    };
    for(const char of value){
      if(char==='\n'||context.measureText(current+char).width>810){draw();current=''}
      if(char!=='\n')current+=char;
    }
    draw();
  }
  newPage();
  for(const item of input){
    if(item.page&&y>110)newPage();
    if(item.text)line(item.text,item.size,item.center);
    if(item.cells){
      const width=812/item.cells.length;
      if(y>1300)newPage();
      context.font='19px Microsoft YaHei';context.textAlign='center';context.strokeStyle='#444';
      item.cells.forEach((text,index)=>{context.strokeRect(90+index*width,y-22,width,38);context.fillText(text,90+(index+.5)*width,y+4,width-8)});
      y+=38;
    }
  }
  newPage();
  return {images,total:images.length};
}
async function run(route,input){
  if(route==='proof')return scan(input);
  if(route==='mark')return mark(input);
  if(route==='preview')return preview(await office('preview',input));
  const material=route==='material'&&['png','jpg','jpeg','pdf'].includes(input.kind);
  const image=route==='analyze'&&input.source==='image';
  if(material||image){
    const file=await openFile(input);
    const pages=[];
    try{
      for(let n=1;n<=file.total;n++){
        const page=await file.page(n);
        let lines=page.lines;
        if(!lines.length){
          const canvas=await page.draw();
          lines=await ocr(canvas);
          const ids=rows=>rows.flatMap(row=>row.text.match(/(?<!\d)\d{10}(?!\d)/g)||[]).sort().join(',');
          const expected=ids(lines);
          if(expected&&lines.some(line=>/名单|学号|姓名|证明/.test(line.text.replace(/\s/g,'')))){
            const refined=await recognizePage(canvas).catch(()=>[]);
            if(ids(refined)===expected)lines=refined;
          }
        }
        pages.push(lines.map(line=>line.text).join('\n'));
      }
    }finally{await file.close()}
    const text=pages.join('\n').trim();
    if(!text)throw Error('未识别到文字');
    if(material)return {text,notice:'请复核识别结果'};
    return office('analyze',{source:'ocr',text});
  }
  return office(route,input);
}
const original=window.fetch.bind(window);
window.fetch=async(url,options={})=>{
  if(typeof url!=='string'||!url.startsWith('/api/'))return original(url,options);
  try{
    const route=url.slice(5);
    const value=await run(route,JSON.parse(options.body||'{}'));
    if(route==='generate'&&value.ok)return new Response(bytes(value.bytes),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(value.fname)}});
    return value instanceof Uint8Array?new Response(value):Response.json(value);
  }catch(error){
    console.error(error.message);
    return Response.json({ok:false,error:error.message},{status:400});
  }
};
})();

