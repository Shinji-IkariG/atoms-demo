import sandbox from '../../shared/sandbox.html?raw'
import type { Version } from '../../shared/contracts.ts'

function download(name: string, content: string, type: string) {
  const href = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = name.replace(/[\\/:*?"<>|]/g, '-')
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(href), 60000)
}
export function exportData(title: string, data: unknown) {
  download(title + '.json', JSON.stringify(data, null, 2), 'application/json;charset=utf-8')
}

export function exportPage(title: string, version: Version) {
  // Ship only the source and a sandbox host. The project cookie and user data stay behind.
  const bundle = JSON.stringify({
    title, key:'atoms:' + version.id, frame:sandbox, files:version.files,
  }).replaceAll('<', '\\u003c')
  const shell = [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; connect-src \'none\'; frame-src \'self\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; font-src data:; img-src data: blob:; media-src data: blob:; base-uri \'none\'; form-action \'none\'">',
    `<style>
      body{margin:0;display:flex;flex-direction:column;height:100dvh;font:14px/1.5 system-ui}
      iframe{display:block;width:100%;flex:1;min-height:0;border:0}
      aside,footer{flex:none;padding:3px 10px;overflow-wrap:anywhere}
      aside,footer:has(output:not(:empty)){background:#fff5db;color:#653900}
      small:not(:empty){display:block;font-size:inherit}
      footer{background:#f1f5f4;color:#284c43;text-align:center;font-variant-numeric:tabular-nums}
    </style>`,
    '<title>应用</title></head><body>',
    version.contentAI ? '<aside>离线版无法实时生成，请手动编辑。</aside>' : '',
    '<iframe title="应用" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe>',
    '<footer><span role="status" aria-describedby="edit-note" aria-live="polite" aria-atomic="true">离线副本 · 数据仅存于此浏览器</span><small id="edit-note"></small><output></output>',
    '<div hidden>有数据未保存，刷新或关闭前请下载最近一次有效记录。 <button type="button" id="retry" disabled>重试最近一次保存</button> <button type="button" id="backup">下载 JSON 备份</button></div></footer>',
    '<script>',
    'const bundle=' + bundle + ';document.title=bundle.title;',
    'const frame=document.querySelector("iframe"), out=document.querySelector("output");',
    `let values={},fault=false,baseline,blocked="";
    try{
      baseline=localStorage.getItem(bundle.key);
      const parsed=baseline===null ? {} : JSON.parse(baseline);
      if(!parsed || typeof parsed!=="object" || Array.isArray(parsed))throw new Error();
      values=parsed;
    }catch{
      blocked="无法读取原有本地数据，已停止保存。";
    }`,
    'frame.addEventListener("load",()=>{ const {port1,port2}=new MessageChannel();',
    'const protectedStorage="已阻止应用在加载时改写原有数据。请核对内容，再手动保存。";',
    `const receipt=document.querySelector("footer span");
    const note=document.getElementById("edit-note");
    const recovery=document.querySelector("footer div");
    let writes=0, paint=0, pending=null;
    let draft=false;
    function confirmLeave(event){
      event.preventDefault();
      event.returnValue="";
    }
    function updateGuard(){
      // The frame can finish submitting before the host has persisted its snapshot.
      if(draft || pending!==null)window.addEventListener("beforeunload",confirmLeave);
      else window.removeEventListener("beforeunload",confirmLeave);
    }
    document.getElementById("backup").onclick=()=>{
      if(pending===null)return;
      const link=document.createElement("a");
      const url=URL.createObjectURL(new Blob([pending],{type:"application/json;charset=utf-8"}));
      link.href=url;
      link.download="offline-backup.json";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    };
    function showError(message){
      cancelAnimationFrame(paint);
      note.textContent=receipt.textContent="";
      out.textContent=message;
    }
    function showBlocked(){
      if(fault)return;
      const next=pending!==null?"请先下载本页记录再刷新。":"请保留未提交的输入，再刷新核对。";
      showError(blocked+next);
    }
    if(blocked)showBlocked();
    const retry=document.getElementById("retry");
    let latest=0, queue=Promise.resolve();
    let edited=false, pendingProtected=false;
    let writing=false;
    const reloadKey="reload:"+bundle.key;
    window.addEventListener("pagehide",event=>{
      if(event.persisted || !writing || blocked || pendingProtected || fault)return;
      try{
        sessionStorage.setItem(reloadKey,JSON.stringify({
          url:location.href,key:bundle.key,baseline,snapshot:pending
        }));
      }catch{}
    });
    function resumeWrite(){
      try{
        const raw=sessionStorage.getItem(reloadKey);
        if(raw===null)return;
        sessionStorage.removeItem(reloadKey);
        if(performance.getEntriesByType("navigation")[0]?.type!=="reload")return;
        const record=JSON.parse(raw);
        if(record.key!==bundle.key || record.url!==location.href)return;
        const snapshot=record.snapshot;
        if(typeof snapshot!=="string" || snapshot===baseline || new TextEncoder().encode(snapshot).length>100000)return;
        const next=JSON.parse(snapshot);
        if(!next || typeof next!=="object" || Array.isArray(next))return;
        if(record.baseline!==null && typeof record.baseline!=="string")return;
        // An unreadable original permits recovery in memory only. Keep the write block.
        if(!blocked && record.baseline!==baseline){
          blocked="本地数据已变更，已停止保存。";
        }else values=next;
        save(snapshot,false);
      }catch{}
    }
    function checkBaseline(){
      if(blocked)return;
      try{
        if(localStorage.getItem(bundle.key)===baseline)return;
        blocked="本地数据已变更，已停止保存。";
      }catch{
        blocked="无法读取原有本地数据，已停止保存。";
      }
      retry.disabled=true;
      showBlocked();
    }
    window.addEventListener("storage",event=>{
      if(event.key!==null && event.key!==bundle.key)return;
      checkBaseline();
    });
    retry.onclick=()=>{
      if(!retry.disabled && pending!==null && !blocked)save(pending,pendingProtected);
    };
    async function save(snapshot,protectedWrite){
      const attempt=++latest;
      retry.disabled=true;
      pendingProtected=protectedWrite;
      pending=snapshot;
      writing=true;
      updateGuard();
      cancelAnimationFrame(paint);
      function commit(){
        checkBaseline();
        if(blocked)return;
        localStorage.setItem(bundle.key,snapshot);
        baseline=snapshot;
        writes++;
      }
      try{
        if(!blocked && globalThis.navigator?.locks?.request){
          // Preserve submission order and let cross-tab storage updates arrive before rechecking.
          const current=queue.then(()=>navigator.locks.request(bundle.key,async ()=>{
            await new Promise(resolve=>setTimeout(resolve,10));
            commit();
          }));
          queue=current.catch(()=>{});
          await current;
        }else commit();
      }catch{
        if(attempt!==latest)return;
        writing=false;
        recovery.hidden=false;
        retry.disabled=!!blocked;
        if(!fault && !pendingProtected && !blocked)showError("此浏览器无法保存本地数据");
        return;
      }
      if(attempt!==latest)return;
      writing=false;
      if(blocked){
        recovery.hidden=false;
        showBlocked();
        return;
      }
      pending=null;
      updateGuard();
      recovery.hidden=true;
      if(fault || pendingProtected)return;
      out.textContent="";
      paint=requestAnimationFrame(()=>{
        note.textContent=edited?"最近的输入尚未确认保存。":"";
        receipt.textContent="本次打开已保存到本地 "+writes+" 次";
      });
    }
    resumeWrite();
    port1.onmessage=({data})=>{
      if(data.type==="form-draft"){
        draft=data.pending===true;
        updateGuard();
      }else if(data.type==="runtime-error"){
        fault=true;
        showError("应用运行时遇到错误");
      }else if(data.type==="save"){
        const snapshot=JSON.stringify(data.values);
        const protectedWrite=data.initializing && out.textContent===protectedStorage;
        edited=false;
        save(snapshot,protectedWrite);
      }else if(!fault && !blocked){
        if(pending!==null && ["storage-protected","storage-full"].includes(data.type))pendingProtected=true;
        if(data.type==="storage-protected")showError(protectedStorage);
        if(data.type==="storage-full")showError("数据超过 100 KB");
        if(data.type==="offline-edit")edited=true;
        if(data.type==="offline-edit" && !out.textContent){
          cancelAnimationFrame(paint);
          note.textContent="本次打开已成功写入本地 "+writes+" 次。最近的输入尚未确认保存，若已主动放弃，可忽略此提示。";
          receipt.textContent="本地保存待确认";
        }
      }
    };`,
    'frame.contentWindow.postMessage({type:"mount",files:bundle.files,values,contentAI:false,offline:true},"*",[port2])},{once:true});',
    'frame.srcdoc=bundle.frame;',
    '</script></body></html>',
  ].join('\n')
  download(title + '-v' + version.number + '.html', shell, 'text/html;charset=utf-8')
}
