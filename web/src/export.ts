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

// The shared form tracker only reports transitions to dirty. A standalone
// input can stay dirty through many saves. Invalidate its previous receipt
// on every trusted edit, ordered on the same port as the ensuing write.
const offlineFrame = sandbox.replace('</head>', `<script>
  function watchEdits(event){
    if(!event.isTrusted || event.source!==parent || event.data?.type!=="mount" || !event.ports[0])return;
    removeEventListener("message",watchEdits,true);
    const port=event.ports[0], send=port.postMessage.bind(port);
    addEventListener("input",event=>{
      if(event.isTrusted)send({type:"offline-edit"});
    },true);
  }
  addEventListener("message",watchEdits,true);
</script></head>`)

export function exportPage(title: string, version: Version) {
  // Ship only the source and a sandbox host. The project cookie and user data stay behind.
  const bundle = JSON.stringify({
    title, key:'atoms:' + version.id, frame:offlineFrame, files:version.files,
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
      footer{background:#f1f5f4;color:#284c43;text-align:center;font-variant-numeric:tabular-nums}
    </style>`,
    '<title>应用</title></head><body>',
    version.contentAI ? '<aside>离线版无法实时生成，请手动编辑。</aside>' : '',
    '<iframe title="应用" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe>',
    '<footer><span role="status" aria-live="polite" aria-atomic="true">本地保存待确认</span><output></output></footer>',
    '<script>',
    'const bundle=' + bundle + ';document.title=bundle.title;',
    'const frame=document.querySelector("iframe"), out=document.querySelector("output");',
    'let values={},fault=false; try{values=JSON.parse(localStorage.getItem(bundle.key)||"{}")}catch{}',
    'frame.addEventListener("load",()=>{ const {port1,port2}=new MessageChannel();',
    'const protectedStorage="已阻止应用在加载时改写原有数据。请核对内容，再手动保存。";',
    `const receipt=document.querySelector("footer span");
    let writes=0, paint=0;
    function showError(message){
      cancelAnimationFrame(paint);
      receipt.textContent="";
      out.textContent=message;
    }
    port1.onmessage=({data})=>{
      if(data.type==="runtime-error"){
        fault=true;
        showError("应用运行时遇到错误");
      }else if(data.type==="save"){
        try{
          localStorage.setItem(bundle.key, JSON.stringify(data.values));
        }catch{
          if(!fault)showError("此浏览器无法保存本地数据");
          return;
        }
        writes++;
        if(fault || (data.initializing && out.textContent===protectedStorage))return;
        out.textContent="";
        // Group rapid writes for the live region. Only completed writes count.
        cancelAnimationFrame(paint);
        paint=requestAnimationFrame(()=>{
          receipt.textContent="本次打开已保存到本地 "+writes+" 次";
        });
      }else if(!fault){
        if(data.type==="storage-protected")showError(protectedStorage);
        if(data.type==="storage-full")showError("数据超过 100 KB");
        if(data.type==="offline-edit" && !out.textContent){
          cancelAnimationFrame(paint);
          receipt.textContent="本地保存待确认";
        }
      }
    };`,
    'frame.contentWindow.postMessage({type:"mount",files:bundle.files,values,contentAI:false},"*",[port2])},{once:true});',
    'frame.srcdoc=bundle.frame;',
    '</script></body></html>',
  ].join('\n')
  download(title + '-v' + version.number + '.html', shell, 'text/html;charset=utf-8')
}
