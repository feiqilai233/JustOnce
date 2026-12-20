let engine;
async function boot(){
  const base=new URL('vendor/',self.location.href).href;
  importScripts(base+'pyodide.js');
  const py=await loadPyodide({indexURL:base});
  await py.loadPackage('lxml');
  const bundle=await fetch('office.zip');
  py.unpackArchive(await bundle.arrayBuffer(),'zip');
  py.runPython(await (await fetch('engine.py?v=130')).text());
  return py.globals.get('invoke');
}
self.onmessage=async({data:{id,route,raw}})=>{
  try{
    engine ||=boot();
    const invoke=await engine;
    postMessage({id,...JSON.parse(invoke(route,raw))});
  }catch(error){engine=null;postMessage({id,error:'浏览器组件启动失败，请刷新重试。'+error.message.slice(-180)})}
};
