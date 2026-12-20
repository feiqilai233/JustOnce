importScripts('vendor/ort.wasm.min.js');
ort.env.wasm.wasmPaths=new URL('vendor/',self.location.href).href;
ort.env.wasm.numThreads=1;
ort.env.wasm.proxy=false;
const init=Promise.all(['det','rec'].map(key=>ort.InferenceSession.create('vendor/ch_PP-OCRv3_'+key+'_infer.onnx',{executionProviders:['wasm']})).concat(fetch('vendor/chars.json').then(r=>r.json())));
async function infer(model,image,w,h,detect){
 const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext('2d');
 ctx.drawImage(image,0,0,w,h);
 const pixels=ctx.getImageData(0,0,w,h).data,plane=w*h;
 const data=new Float32Array(3*plane);
 for(let channel=0;channel<3;channel++){
   const mean=detect?[.485,.456,.406][channel]:.5;
   const std=detect?[.229,.224,.225][channel]:.5;
   for(let i=0;i<plane;i++)data[channel*plane+i]=(pixels[i*4+2-channel]/255-mean)/std;
 }
 const result=await model.run({[model.inputNames[0]]:new ort.Tensor('float32',data,[1,3,h,w])});
 return result[model.outputNames[0]].data;
}
function regions(map,w,h){
 const stack=new Int32Array(map.length),items=[];
 for(let seed=0;seed<map.length;seed++){
   if(map[seed]<.35)continue;
   let left=w,right=0,top=h,bottom=0,count=0,end=1;
   stack[0]=seed;map[seed]=0;
   while(end){
     const index=stack[--end],x=index%w,y=Math.floor(index/w);
     count++;left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
     for(const next of [index+1,index-1,index+w,index-w]){
       if(map[next]>=.35){stack[end++]=next;map[next]=0}
     }
   }
   const width=right-left+1,height=bottom-top+1;
   if(count<14||height<3||width<3||height>width*3)continue;
   const pad=width*height/(width+height)*.68;
   items.push({left:Math.max(0,left-pad),top:Math.max(0,top-pad),right:Math.min(w,right+pad+1),bottom:Math.min(h,bottom+pad+1)});
 }
 return items.sort((a,b)=>a.top-b.top).slice(0,1200);
}
async function read(image){
 const [det,rec,alphabet]=await init;
 const scale=Math.min(1600/Math.max(image.width,image.height),1088/Math.min(image.width,image.height));
 const w=Math.max(32,32*Math.round(image.width*scale/32)),h=Math.max(32,32*Math.round(image.height*scale/32));
 const boxes=regions(await infer(det,image,w,h,true),w,h),output=[];
 for(const region of boxes){
   const x=region.left*image.width/w,y=region.top*image.height/h,width=(region.right-region.left)*image.width/w,height=(region.bottom-region.top)*image.height/h;
   const target=Math.min(1280,Math.max(32,Math.round(48*width/height)));
   const crop=new OffscreenCanvas(target,48);
   crop.getContext('2d').drawImage(image,x,y,width,height,0,0,target,48);
   const scores=await infer(rec,crop,target,48,false);
   let text='',last=-1,confidence=0;
   for(let base=0;base<scores.length;base+=alphabet.length){
     let best=0;
     for(let j=1;j<alphabet.length;j++)if(scores[base+j]>scores[base+best])best=j;
     if(best&&best!==last){text+=alphabet[best];confidence+=scores[base+best]}
     last=best;
   }
   if(text.trim()&&confidence/text.length>.48)output.push({text,x,y,w:width,h:height});
 }
 const lines=[];
 for(const box of output){
   const center=box.y+box.h/2;
   let line=lines.find(row=>Math.abs(row.center-center)<box.h*.44);
   if(!line){line={center,boxes:[]};lines.push(line)}
   line.boxes.push(box);
 }
 for(const line of lines)line.text=line.boxes.sort((a,b)=>a.x-b.x).map(box=>box.text).join(' ');
 return lines.sort((a,b)=>a.center-b.center);
}
onmessage=async({data})=>{
 try{postMessage({lines:await read(data)})}catch(error){postMessage({error:String(error)})}finally{data.close()}
};
