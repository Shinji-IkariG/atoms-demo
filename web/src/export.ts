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
    '<style>body{margin:0}iframe{display:block;width:100%;height:100dvh;border:0}output{position:fixed;bottom:8px;left:8px;background:#fff5db;font:14px system-ui;pointer-events:none}</style>',
    '<title>应用</title></head><body><iframe title="应用" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe><output></output>',
    version.contentAI ? '<style>body{display:flex;flex-direction:column;height:100dvh}iframe{min-height:0}</style><aside style="order:-1;flex:none;background:#fff5db;font:14px system-ui">离线版无法实时生成，请手动编辑。</aside>' : '',
    '<script>',
    'const bundle=' + bundle + ';document.title=bundle.title;',
    'const frame=document.querySelector("iframe"), out=document.querySelector("output");',
    'let values={},fault=false; try{values=JSON.parse(localStorage.getItem(bundle.key)||"{}")}catch{}',
    'frame.addEventListener("load",()=>{ const {port1,port2}=new MessageChannel();',
    'const protectedStorage="已阻止应用在加载时改写原有数据。请核对内容，再手动保存。";',
    'port1.onmessage=e=>{if(e.data.type==="save"){try{localStorage.setItem(bundle.key, JSON.stringify(e.data.values));if(!fault&&(!e.data.initializing||out.textContent!==protectedStorage))out.textContent=""}catch{if(!fault)out.textContent="此浏览器无法保存本地数据"}}',
    'if(!fault&&e.data.type==="storage-protected")out.textContent=protectedStorage;',
    'if(!fault&&e.data.type==="storage-full")out.textContent="数据超过 100 KB";if(e.data.type==="runtime-error"){fault=true;out.textContent="应用运行时遇到错误"}};',
    'frame.contentWindow.postMessage({type:"mount",files:bundle.files,values,contentAI:false},"*",[port2])},{once:true});',
    'frame.srcdoc=bundle.frame;',
    '</script></body></html>',
  ].join('\n')
  download(title + '-v' + version.number + '.html', shell, 'text/html;charset=utf-8')
}
