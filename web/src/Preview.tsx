import { recall } from './client.ts'
import { ContentConsent } from './ContentConsent.tsx'
import { useContent } from './useContent.ts'
import { useLayoutEffect, useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, Cloud, LoaderCircle, MousePointer2, RotateCcw } from 'lucide-react'
import type { AppState, Version } from '../../shared/contracts.ts'
import { MAX_DATA } from '../../shared/limits.ts'
import type { useAppData } from './useAppData.ts'

const protectedStorage = '已阻止应用在加载时改写原有数据。请核对内容，再手动保存。'
export type Selection = { selector: string, tag: string, staticText?: boolean }
// Mirror the sandbox's structural steps and positive, five-digit maximum indices.
const tags = new Set('body main header footer nav aside section article div span p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table thead tbody tfoot tr th td form fieldset legend label button input select option textarea a img svg canvas video audio figure figcaption details summary dialog strong em b i small time code pre output progress hr br'.split(' '))
function validSelection({ selector, tag }: Selection) {
  if (typeof selector !== 'string' || selector.length > 260 || typeof tag !== 'string') return false
  let leaf = ''
  for (const step of selector.split(' > ')) {
    if (/^:nth-child\([1-9]\d{0,4}\)$/.test(step)) {
      leaf = 'element'
    } else {
      const match = /^([a-z][a-z0-9]*)(?::nth-of-type\([1-9]\d{0,4}\))?$/.exec(step)
      if (!match?.[1] || !tags.has(match[1])) return false
      leaf = match[1]
    }
  }
  return tag === leaf
}

// Keep the single-rule grammar identical in Preview.tsx and sandbox.html.
const step = String.raw`(?:(?:${[...tags].join('|')})(?::nth-of-type\([1-9]\d{0,4}\))?|:nth-child\([1-9]\d{0,4}\))`
const hex = '#[a-fA-F0-9]{6}(?:[a-fA-F0-9]{2})?'
const lengthPx = '(?:0|[0-9]{1,3}px)'
const declaration = String.raw`(?:(?:background-color|color|border-color)\s*:\s*${hex}|border-radius\s*:\s*${lengthPx}|box-shadow\s*:\s*(?:none|(?:${lengthPx}\s+){3}${hex}))`
const styleRule = new RegExp(String.raw`^\s*(${step}(?: > ${step})*)\s*\{(?:\s*${declaration}(?:\s*!important)?\s*;)+\s*\}\s*$`)
const matchStyle = RegExp.prototype.exec.bind(styleRule)

type Props = {
  restoring?: boolean,
  stylePreview?: string,
  projectId:string, projectTitle:string, revision:number, manual:boolean, contentGrant:boolean, contentEnabled:boolean,
  version: Version, data: AppState, historical: boolean, inspect: boolean,
  onSelect: (selection: Selection) => void, onEscape: () => void, onReload: () => void,
  onRuntimeFeedback?: () => void,
  dataQueue: ReturnType<typeof useAppData>,
}

export function Preview(props: Props) {
  const { version, data, inspect, historical, dataQueue } = props
  // Editor updates the versioned draft before rendering a selection or clearing it.
  const draft = historical || inspect ? null :
    recall<{ version:string, target:Selection } | null>('selection-' + props.projectId, null)
  const picked = draft?.version === version.id ? draft.target : null
  const status = dataQueue.status
  const frameRef = useRef<HTMLIFrameElement>(null)
  const channel = useRef<MessagePort | null>(null)
  const latest = useRef(props)
  latest.current = props
  const [ready, setReady] = useState(false)
  const [failure, setFailure] = useState<'runtime' | 'navigation'>()
  const error = failure === 'navigation' ? '预览发生了页面跳转。请刷新预览后再试。'
    : failure === 'runtime' ? (props.manual ? '应用运行时遇到错误。请在项目的代码面板中检查问题。'
      : '应用运行时遇到错误。可以描述问题让 AI 修改，或检查代码。') : ''
  const grant = props.contentGrant && version.contentAI === true && !historical
  const content = useContent(channel, {
    projectId:props.projectId, revision:props.revision, versionId:version.id,
    enabled:grant && props.contentEnabled && !inspect && !error,
  })
  const [storageError, setStorageError] = useState('')
  const alive = useRef(true)
  const [timedOut, setTimedOut] = useState(false)
  const initial = useRef(data)
  function receive(e: MessageEvent) {
    const msg = e.data
    if (!alive.current || !msg || typeof msg !== 'object') return
    if (msg.type === 'content-request' && e.target === channel.current) content.receive.current(msg)
    if (msg.type === 'ready') setReady(true)
    if (msg.type === 'form-draft' && e.target === channel.current && frameRef.current)
      frameRef.current.dataset.formDraft = String(msg.pending === true)
    if (msg.type === 'form-edited' && e.target === channel.current && frameRef.current)
      frameRef.current.dataset.edited = 'true'
    if (msg.type === 'form-submitted' && e.target === channel.current && frameRef.current)
      frameRef.current.dataset.edited = 'submitted'
    if (msg.type === 'runtime-error') setFailure('runtime')
    if (msg.type === 'storage-full') setStorageError('应用数据已超过 100 KB，本次更改无法保存。')
    if (msg.type === 'storage-protected') setStorageError(protectedStorage)
    if (msg.type === 'escape') latest.current.onEscape()
    if (msg.type === 'selected' && latest.current.inspect && e.target === channel.current && validSelection(msg)) {
      latest.current.onSelect({ tag: msg.tag, selector: msg.selector, staticText:msg.staticText === true })
    }
    if (msg.type !== 'save' || historical || !msg.values || Array.isArray(msg.values) || typeof msg.values !== 'object') return
    try {
      const json = JSON.stringify(msg.values)
      if (new TextEncoder().encode(json).length > MAX_DATA) throw Error()
      latest.current.dataQueue.enqueue(version.id, initial.current.revision, JSON.parse(json))
      setStorageError(previous => msg.initializing && previous === protectedStorage ? previous : '')
    } catch { setStorageError('仅支持保存 100 KB 以内的 JSON 数据。') }
  }
  function mount(element: HTMLIFrameElement) {
    if (channel.current || !element.contentWindow) {
      channel.current?.close()
      setFailure('navigation')
      return
    }
    const { port1, port2 } = new MessageChannel()
    channel.current = port1
    port1.onmessage = receive
    element.contentWindow.postMessage({
      type: 'mount', historical, contentGrant:grant, contentAI:content.available(), files: version.files, values: initial.current.values, inspect,
    }, '*', [port2])
  }
  useLayoutEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), 8000)
    alive.current = true
    return () => {
      clearTimeout(timer)
      alive.current = false
      channel.current?.close()
      channel.current = null
    }
  }, [])
  useEffect(() => { channel.current?.postMessage({ type:'inspect', active: inspect }) }, [inspect, ready])
  useEffect(() => {
    if (!ready || historical) return
    const css = props.stylePreview
    const selector = !inspect && typeof css === 'string' && css.length <= 1200 && matchStyle(css)?.[1]
    channel.current?.postMessage({ type:'style-preview', css:selector && selector.length <= 260 ? css : '' })
  }, [ready, historical, inspect, props.stylePreview])
  return <div className="frame-root">
    {content.dialog && <ContentConsent frameRef={frameRef} projectTitle={props.projectTitle} versionNumber={version.number} {...content.dialog}/>}
    {/* Hide without unmounting so scripted focus cannot bypass inert during restore. */}
    <iframe className={props.restoring ? 'restoring' : undefined} inert={props.restoring || !ready} ref={frameRef} title="应用预览" sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer"
      onLoad={e => mount(e.currentTarget)} src="/sandbox"/>
    {props.restoring ? <div className="frame-loading restore-loading" role="status">
      <span><LoaderCircle className="spin" size={18}/>正在恢复版本…</span>
    </div> : !ready && !error && <div className="frame-loading">
      {timedOut ? <button className="tool" onClick={props.onReload}><RotateCcw size={15}/>加载较慢，重新打开预览</button>
        : <><LoaderCircle className="spin" size={18}/>正在载入预览</>}
    </div>}
    {inspect && <span className="inspect-info"><MousePointer2 size={14}/>点选想要修改的元素</span>}
    {typeof picked?.tag === 'string' && typeof picked.selector === 'string' &&
      <span className="inspect-info" role="status" style={{ maxWidth:'94%' }}>
        <MousePointer2 size={14}/>已选择 &lt;{picked.tag}&gt;
        <span dir="rtl" style={{ overflow:'hidden', textOverflow:'ellipsis' }}><bdi dir="ltr">{picked.selector}</bdi></span>
      </span>}
    {(error || storageError) ? <div className="frame-warning" role="alert">
      <AlertCircle size={16}/><span>{error || storageError}</span>
      {failure === 'runtime' && props.onRuntimeFeedback &&
        <button className="link" onClick={props.onRuntimeFeedback}>带到追改</button>}
      {!error && storageError === protectedStorage
        ? <button className="link" onClick={() => setStorageError('')}>知道了</button>
        : <button className="link" onClick={props.onReload}>重新载入</button>}
    </div> : !historical && (status === 'saving' || status === 'saved') && <div className="cloud-state" role="status">
      {status === 'saving' ? <><Cloud size={14}/>保存应用数据…</> : <><Check size={14}/>数据已保存</>}
    </div>}
  </div>
}
