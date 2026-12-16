import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, Cloud, CloudOff, LoaderCircle, MousePointer2, RotateCcw } from 'lucide-react'
import type { AppState, Version } from '../../shared/contracts.ts'
import { MAX_DATA } from '../../shared/limits.ts'
import { api, explain } from './client.ts'

export type Selection = { selector: string, tag: string }
type Props = {
  id: string, version: Version, data: AppState, historical: boolean, inspect: boolean,
  onSelect: (selection: Selection) => void, onEscape: () => void, onSave: (data: AppState) => void,
  onUnsaved: (backup: AppState['values'] | null) => void, onReload: () => void, onBusy: (saving: boolean) => void,
}

export function Preview(props: Props) {
  const { id, version, data, inspect, historical } = props
  const channel = useRef<MessagePort | null>(null)
  const latest = useRef(props)
  latest.current = props
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<'saving' | 'saved' | 'error' | 'idle'>('idle')
  const [message, setMessage] = useState('')
  const state = useRef(data)
  const queue = useRef<AppState['values'] | null>(null)
  const saving = useRef(false)
  const alive = useRef(true)
  const [timedOut, setTimedOut] = useState(false)

  async function flush() {
    if (saving.current || historical || !alive.current) return
    saving.current = true
    latest.current.onBusy(true)
    setStatus('saving')
    try {
      while (queue.current && alive.current) {
        const values = queue.current
        const saved = await api.save(id, { versionId: version.id, revision: state.current.revision, values })
        if (queue.current === values) queue.current = null
        latest.current.onUnsaved(null)
        if (!alive.current) return
        state.current = saved
        latest.current.onSave(saved)
      }
      if (alive.current) setStatus('saved')
    } catch (err) {
      latest.current.onUnsaved(queue.current)
      if (alive.current) { setStatus('error'); setMessage(explain(err)) }
    } finally {
      saving.current = false
      if (alive.current) latest.current.onBusy(false)
    }
  }
  function receive(e: MessageEvent) {
    const msg = e.data
    if (!alive.current || !msg || typeof msg !== 'object') return
    if (msg.type === 'ready') setReady(true)
    if (msg.type === 'runtime-error') setError('应用运行时遇到错误。可以描述问题让 AI 修改，或检查代码。')
    if (msg.type === 'storage-full') setError('应用数据已超过 100 KB，本次更改无法保存。')
    if (msg.type === 'escape') latest.current.onEscape()
    if (msg.type === 'selected' && latest.current.inspect && typeof msg.selector === 'string' &&
        typeof msg.tag === 'string' && msg.selector.length <= 260 && msg.tag.length <= 32) {
      latest.current.onSelect({ tag: msg.tag, selector: msg.selector })
    }
    if (msg.type !== 'save' || historical || !msg.values || Array.isArray(msg.values) || typeof msg.values !== 'object') return
    try {
      const json = JSON.stringify(msg.values)
      if (new TextEncoder().encode(json).length > MAX_DATA) throw Error()
      queue.current = JSON.parse(json)
      void flush()
    } catch { setError('仅支持保存 100 KB 以内的 JSON 数据。') }
  }
  function mount(element: HTMLIFrameElement) {
    if (channel.current || !element.contentWindow) {
      setError('预览发生了页面跳转。请刷新预览后再试。')
      return
    }
    const { port1, port2 } = new MessageChannel()
    channel.current = port1
    port1.onmessage = receive
    element.contentWindow.postMessage({
      type: 'mount', files: version.files, values: state.current.values, inspect,
    }, '*', [port2])
  }
  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), 8000)
    const guard = (e: BeforeUnloadEvent) => {
      if (saving.current || queue.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', guard)
    return () => {
      clearTimeout(timer)
      alive.current = false
      latest.current.onBusy(false)
      channel.current?.close()
      window.removeEventListener('beforeunload', guard)
    }
  }, [])
  useEffect(() => { channel.current?.postMessage({ type:'inspect', active: inspect }) }, [inspect, ready])
  useEffect(() => {
    if (status !== 'saved') return
    const timer = setTimeout(() => setStatus('idle'), 2000)
    return () => clearTimeout(timer)
  }, [status])
  return <div className="frame-root">
    <iframe title="应用预览" sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer"
      onLoad={e => mount(e.currentTarget)} src="/sandbox"/>
    {!ready && !error && <div className="frame-loading">
      {timedOut ? <button className="tool" onClick={props.onReload}><RotateCcw size={15}/>加载较慢，重新打开预览</button>
        : <><LoaderCircle className="spin" size={18}/>正在载入预览</>}
    </div>}
    {inspect && <span className="inspect-info"><MousePointer2 size={14}/>点选想要修改的元素</span>}
    {(error || status === 'error') ? <div className="frame-warning" role="alert">
      {status === 'error' ? <CloudOff size={16}/> : <AlertCircle size={16}/>}
      <span>{status === 'error' ? message : error}</span>
      {status === 'error' && <button className="link" onClick={flush}>重试</button>}
      <button className="link" onClick={props.onReload}>重新载入</button>
    </div> : status !== 'idle' && <div className="cloud-state" role="status">
      {status === 'saving' ? <><Cloud size={14}/>保存应用数据…</> : <><Check size={14}/>数据已保存</>}
    </div>}
  </div>
}
