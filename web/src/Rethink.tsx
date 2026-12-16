import { GenerationContext } from './GenerationContext.ts'
import { useContext, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, FilePlus2, LoaderCircle, X } from 'lucide-react'
import type { Project } from '../../shared/contracts.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { api, explain, healthName, ProjectError, projectURL, recall, remember } from './client.ts'
import './rethink.css'

type Request = { id:string, requestId:string, prompt:string }
export type Source = { project:Project, approved?:{ number:number, plan:string } }

export function Rethink({ project, approved, close, refresh, manual:openedManual }: Source & { manual:boolean, close:()=>void, refresh?:()=>void }) {
  const mode = useContext(GenerationContext)
  const dialog = useRef<HTMLDialogElement>(null)
  const busy = useRef(false)
  // Background health refreshes must not change a draft action into a generation request.
  const [manual] = useState(openedManual)
  // Keep uncertain manual copies separate from unfinished generation requests.
  const key = (manual ? 'rethink-draft-' : 'rethink-') + project.id
  const [retry, setRetry] = useState(() => recall<Request | null>(key, null))
  const [source, choose] = useState<'project' | 'plan'>('project')
  const [texts, edit] = useState({ project:project.prompt, plan:approved?.plan ?? '' })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [destination, setDestination] = useState('')
  const [result, setResult] = useState('')
  const text = retry?.prompt ?? texts[source]
  const valid = !!text.trim() && text.length <= MAX_PROMPT

  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  async function submit() {
    if (!valid || busy.current || result) return
    busy.current = true
    setPending(true)
    setError('')
    const input = retry ?? { id:crypto.randomUUID(), requestId:crypto.randomUUID(), prompt:text.trim() }
    const { id, requestId, prompt } = input
    let created = false
    function finish(message:string) {
      remember(key, null)
      setDestination(id)
      setResult(message)
      refresh?.()
    }
    try {
      if (!retry && !manual) {
        const health = await api.health()
        if (!health.generation) return setError('生成服务' + healthName(health) + '，尚未创建新项目。')
      }
      if (!retry) {
        // Keep both request IDs before either POST. Never borrow the home or source drafts.
        if (!remember(key, input)) return setError('无法暂存请求，请允许浏览器暂存后再试。尚未发送。')
        setRetry(input)
      }
      const target = await api.create({ id, prompt })
      created = true
      setDestination(id)
      if (retry) {
        // The first reply may be lost, or someone may have continued in the destination.
        const fresh = await api.workspace(id)
        if (fresh.jobs.length || fresh.project.activeId || fresh.project.prompt !== prompt) {
          return finish('新项目已有进展，未重复发送。打开新项目查看最新状态。')
        }
      }
      if (manual) return finish('需求草稿已保存。打开新项目可修改名称和需求。')
      try {
        await api.start(id, { id:requestId, instruction:prompt, kind:'plan', baseId:null, revision:target.revision })
      } catch (e) {
        const state = await api.workspace(id).catch(() => null)
        if (!state?.jobs.some(job => job.id === requestId)) throw e
      }
      finish('已在新项目中请求方案。请打开新项目核对，批准后才会构建。')
    } catch (e) {
      if (e instanceof ProjectError && e.code === 'CONFLICT') {
        const state = await api.workspace(id).catch(() => null)
        if (state) return finish('新项目已发生变化，请打开核对。')
      }
      if (e instanceof ProjectError && e.code === 'INVALID_REQUEST' && !created) {
        remember(key, null)
        setRetry(null)
      }
      setError(explain(e))
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return <dialog ref={dialog} className="help rethink" aria-label="按需求新建"
    onCancel={e => { e.preventDefault(); if (!busy.current) close() }}>
    <div className="section-bar">
      <h2><FilePlus2 size={18}/>按需求新建</h2>
      <button type="button" className="icon" aria-label="关闭新建窗口" disabled={pending} onClick={close}><X size={17}/></button>
    </div>
    {result ? <p role="status">{result}</p> : <>
      <p>仅使用下方文字，不带原项目的代码和数据。「{project.title}」保持不变。</p>
      {approved && !retry && <div role="group" aria-label="需求来源" className="switcher">
        <button type="button" aria-pressed={source === 'project'} disabled={pending} onClick={() => choose('project')}>已保存需求</button>
        <button type="button" aria-pressed={source === 'plan'} disabled={pending} onClick={() => choose('plan')}>v{approved.number} 已批准方案</button>
      </div>}
      <label>新项目需求
        <textarea rows={7} value={text} maxLength={MAX_PROMPT} readOnly={!!retry || pending}
          onChange={e => edit({ ...texts, [source]:e.target.value })}/>
      </label>
      <small>{text.length} / {MAX_PROMPT}</small>
      {pending ? <p role="status">{manual ? '正在保存需求草稿…' : '正在确认新项目和方案请求…'}</p>
        : retry ? <p>上次请求结果待确认。重试会沿用同一项目和请求。</p>
        : manual ? <p>手动模式仅保存独立需求草稿，不会请求方案或生成应用。</p>
        : mode === 'service' ? <p>点「先看方案」会创建独立项目。拟定和批准后的构建均使用服务端配置的 API 密钥，按提供方规则计费。成品当前无法调用应用内 AI。</p>
        : mode !== 'local' ? <p>点「先看方案」会创建独立项目。拟定和批准后的构建均会调用模型，可能产生费用。{mode === 'unavailable' && '成品当前无法调用应用内 AI。'}</p>
        : <p>点「先看方案」会创建独立项目并使用个人 Codex 额度。批准方案后才会构建。</p>}
      {error && <p role="alert">{error}</p>}
    </>}
    <div className="editor-bar">
      {!destination || pending ? <button type="button" className="tool" disabled={pending} onClick={close}>取消</button> :
        <a className={result ? 'primary' : 'link'} href={projectURL(destination)} target="_blank" rel="noopener noreferrer">
          打开新项目<ArrowUpRight size={15}/>
        </a>}
      {!result && <button type="button" className="primary" disabled={pending || !valid} onClick={submit}>
        {pending && <LoaderCircle className="spin" size={15}/>}{pending ? '正在提交' : retry ? '重试原请求' : manual ? '创建需求草稿' : '先看方案'}
      </button>}
    </div>
  </dialog>
}
