import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { onSaveKey, saveKey } from './ui.ts'
import { ArrowUp, FilePlus2, LayoutTemplate, ListChecks, LoaderCircle, Palette, Paperclip, Sparkles, UsersRound, X } from 'lucide-react'
import type { Mode } from '../../shared/contracts.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { api, type HomeDraft, type Health, healthName, explain, projectURL, recall, remember } from './client.ts'
import { ModeMenu } from './ModeMenu.tsx'
import type { Theme } from './Styles.tsx'
import { QuickExamples } from './QuickExamples.tsx'
import { IdeaStarters } from './IdeaStarters.tsx'
import './propose.css'
import './connection-recovery.css'

// A timeout leaves the server outcome unknown. Keep the draft IDs for replay.
async function within<T>(request: Promise<T>, ms = 6000) {
  let timer: number | undefined
  try {
    return await Promise.race([request, new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error('timeout')), ms)
    })])
  } finally {
    window.clearTimeout(timer)
  }
}

const guides = [
  { label: '使用人群', prefix: '谁会使用它：', icon: UsersRound },
  { label: '核心功能', prefix: '需要实现的功能：', icon: ListChecks },
  { label: '界面风格', prefix: '界面风格：', icon: LayoutTemplate },
]
type Props = {
  ready: boolean, samples:'local' | 'manual' | undefined, connection?: Health,
  offline:boolean, checking:boolean, retry:() => void, theme?: Theme, remove: () => void
}
export function Composer({ ready, samples, connection, offline, checking, retry, theme, remove }: Props) {
  const [draft, setDraft] = useState<HomeDraft>(() => recall('new', { prompt: '', id: '' }))
  const [mode, setMode] = useState<Mode>(() => recall('mode', 'build'))
  const [pending, setPending] = useState<Mode | 'draft'>()
  const [created, setCreated] = useState(false)
  const [error, setError] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const value = draft.prompt.trim() + (theme ? '\n视觉风格：' + theme.prompt : '')
  const manual = samples === 'manual'
  const canGenerate = connection?.generation && !manual
  const disabled = !!pending || offline || !ready || !draft.prompt.trim()
  const label = mode === 'build' ? '先看方案' : '生成计划'
  const savedStatus = {
    draft: '草稿已保存',
    plan: mode === 'build' ? '项目已保存，正在请求方案…' : '项目已保存，正在请求计划…',
    build: '项目已保存，正在启动构建…',
  }
  useEffect(() => {
    if (location.hash === '#new' || theme) field.current?.focus({ preventScroll: true })
  }, [theme])
  function switchMode(kind: Mode) { setMode(kind); remember('mode', kind) }
  function change(prompt: string) {
    // Idempotency follows the normalized request, not how many keystrokes it took.
    const next = { ...draft, prompt }
    setDraft(next)
    remember('new', prompt || draft.kind || draft.accepted ? next : null)
    setError('')
  }

  // Run after the trial dialog closes and React commits the textarea value.
  const [placement, setPlacement] = useState<{ cursor: number }>()
  useLayoutEffect(() => {
    const input = field.current
    if (!placement || !input) return
    const { cursor } = placement
    input.focus()
    input.setSelectionRange(cursor, cursor)
    if (cursor === input.value.length) input.scrollTop = input.scrollHeight
  }, [placement])

  function append(text: string, checkExisting = false) {
    const current = field.current?.value ?? ''
    const start = current.indexOf(text)
    if (checkExisting && start >= 0) {
      setPlacement({ cursor: start + text.length })
      return
    }
    const next = current + (current && !current.endsWith('\n') ? '\n' : '') + text
    if (next.length > MAX_PROMPT) return setError('加入后将超过 ' + MAX_PROMPT + ' 字，请精简后再试。')
    change(next)
    setPlacement({ cursor: next.length })
  }
  async function importFile(doc?: File) {
    if (!doc) return
    if (file.current) file.current.value = ''
    if (!/\.(txt|md)$/i.test(doc.name)) return setError('请选择 .txt 或 .md 文档。')
    if (doc.size > MAX_PROMPT * 4) return setError('文件过大，请导入不超过 ' + MAX_PROMPT + ' 字的文本。')
    try {
      const data = new TextDecoder('utf-8', { fatal: true }).decode(await doc.arrayBuffer()).trim()
      if (!data || data.includes('\0')) return setError('请使用有内容的纯文本文档。')
      append(data)
    } catch { setError('无法读取文件，请选择 UTF-8 编码的文档。') }
  }
  async function create(kind: Mode | 'draft', e?: FormEvent) {
    e?.preventDefault()
    if (disabled || submitting.current) return
    if (value.length > MAX_PROMPT) return setError('加上风格后将超过 ' + MAX_PROMPT + ' 字，请精简后再试。')
    if (kind !== 'draft' && !canGenerate) return
    const same = !draft.sent || draft.sent === value
    const jobKind = kind === 'draft' ? undefined : kind
    if (draft.accepted && draft.sent === value) {
      location.assign(projectURL(draft.id))
      return
    }
    submitting.current = true
    setCreated(false)
    setPending(kind)
    setError('')
    try {
      const id = (same && !draft.accepted && draft.id) || crypto.randomUUID()
      const requestId = (id === draft.id && kind === draft.kind && draft.requestId) || crypto.randomUUID()
      const next = {
        prompt: draft.prompt, id, sent: value, requestId, kind: jobKind,
        submitted: { prompt: draft.prompt, theme: theme?.id ?? '', mode },
      }
      setDraft(next)
      remember('new', next)
      const p = await within(api.create({ id, prompt: value }))
      if (p.id !== id) throw new Error('Unexpected project')
      setCreated(true)
      if (kind !== 'draft') {
        try { await within(api.start(id, { id: requestId, instruction: value, kind, baseId: null, revision: p.revision })) }
        catch (error) {
          const state = await within(api.workspace(id), 2000).catch(() => null)
          if (!state?.jobs.some(j => j.id === requestId)) throw error
        }
      }
      // Navigation can be cancelled without throwing. Keep the receipt until arrival.
      const accepted = { ...next, accepted: true }
      setDraft(accepted)
      remember('new', accepted)
      remember('review-' + p.id, kind === 'plan' && mode === 'build')
      location.assign(projectURL(p.id))
    } catch (error) {
      setError(explain(error))
    } finally {
      setPending(undefined)
      submitting.current = false
    }
  }

  return <>
  <section className="hero" aria-labelledby="hero-title">
    <img className="art" src="/orbit.svg" width="210" height="86" alt=""/>
    <h1 id="hero-title">今天想做什么应用？</h1>
    <form className="composer" onSubmit={e => create('plan', e)} onKeyDown={e => onSaveKey(e, () => create('plan'))}>
      <div className="input-panel" onDragOver={e => e.preventDefault()} onDrop={e => {
        e.preventDefault()
        if (!pending) void importFile(e.dataTransfer.files[0])
      }}>
        {theme && <div className="style-choice">
          <Palette size={15}/><span><b>{theme.label}</b>　{theme.prompt}</span>
          <button type="button" aria-label="移除风格" onClick={remove}><X size={15}/></button>
        </div>}
        <textarea ref={field} aria-label="描述你的想法" id="new" rows={3} maxLength={MAX_PROMPT}
          placeholder={manual || mode === 'build' ? '描述你的想法，谁会用它，想解决什么问题？' : '告诉我目标，我会先拟一份可修改的计划…'}
          value={draft.prompt} onChange={e => change(e.target.value)} readOnly={!!pending}/>
        <div className="composer-bar">
          <input ref={file} type="file" accept=".txt,.md" hidden onChange={e => importFile(e.target.files?.[0])}/>
          <button type="button" className="icon attach" disabled={!!pending} title="导入 .txt 或 .md 文档" aria-label="导入文本"
            onClick={() => file.current?.click()}><Paperclip size={18}/></button>
          {!manual && <ModeMenu home value={mode} change={switchMode} disabled={!!pending}/>}
          <div className="create">
            <button className={manual ? 'submit' : 'tool as-draft'} type="button" disabled={disabled}
              onClick={() => create('draft')} aria-label="存为草稿（创建草稿）" title="仅保存草稿，不调用 AI">
              {pending === 'draft' ? <LoaderCircle className="spin" size={15}/> : <FilePlus2 size={16}/>}
              {manual ? <strong>存为草稿</strong> : <span>存为草稿</span>}
            </button>
            {!manual && <>
              <button type="button" className="tool direct-build" aria-label="开始构建" title="直接构建可能立即调用模型，关键操作不明确时可能先提问"
                disabled={disabled || !canGenerate} onClick={() => create('build')}>
                {pending === 'build' && <LoaderCircle className="spin" size={15}/>}直接构建
              </button>
              <button type="submit" disabled={disabled || !canGenerate} className="submit" aria-label={label} title={label + ' (' + saveKey + ' + Enter)'}>
                <strong>{label}</strong><span>{pending === 'plan' ? <LoaderCircle className="spin" size={18}/> : <ArrowUp size={19} strokeWidth={2.3}/>}</span>
              </button>
            </>}
          </div>
        </div>
      </div>
      {value.length >= MAX_PROMPT - 500 && <div className="small">{value.length} / {MAX_PROMPT}</div>}
      {!pending && ready && canGenerate && <p className="small proposal-note">
        <span>存草稿不调用 AI。{mode === 'build' ? '方案' : '计划'}可修改，确认后再构建。直接构建可能立即调用 AI。</span>
        <kbd>{saveKey} + Enter</kbd>
      </p>}
      {pending && <p role="status" className="small">{created ? savedStatus[pending] : '正在保存项目…'}</p>}
      {draft.accepted && !error && <p role="status" className="small">
        项目已保存。{draft.sent === value && '再次提交将打开原项目。'}<a href={projectURL(draft.id)}>打开已保存的项目查看进度</a>
      </p>}
      {error && <p role="alert" className="error">{error}{created && draft.id && <> <a href={projectURL(draft.id)}>打开已保存的项目查看进度</a></>}</p>}
      {!pending && !ready && <p className="small proposal-note" role="status">工作区尚未就绪，可以先填写需求。</p>}
      {!pending && ready && !canGenerate && <>
        <p className="connection-warning" role="status">
          {offline ? '浏览器已离线，暂时无法保存项目。可手动检查工作区连接，联网后将自动检查。'
            : manual ? 'AI 生成未启用。可保存需求草稿、手动体验示例并保存为项目。'
            : connection?.availability === 'disabled' ? '生成服务未启用。可以先存为草稿，启用服务后再生成。'
            : <>生成服务{healthName(connection)}。可以先存为草稿，稍后再生成。</>}
        </p>
        {(offline || (!manual && connection && connection.availability !== 'disabled')) &&
          <div className="connection-recovery">
            <button type="button" aria-disabled={checking} onClick={checking ? undefined : retry}>{checking ? '检查中…' : '重新检查'}</button>
            {!offline && <span>{connection?.availability === 'busy' ? '等待空位后' : '恢复后'}点击「{label}」。</span>}
          </div>}
      </>}
      <div className={'guides' + (value ? '' : ' starters')} role="group" aria-label="补充需求">
        {!value ? <IdeaStarters disabled={!!pending} onPick={prompt=>append(prompt,true)}/> : guides.map(({ label, prefix, icon: Icon }) =>
          <button type="button" key={label} onClick={() => append(prefix, true)} disabled={!!pending}>
            <Icon size={15}/>{label}
          </button>)}
        {manual ? <button type="button" disabled={!!pending} onClick={() => append('验收标准：',true)}>
          <ListChecks size={15}/>验收标准
        </button> : <button type="button" disabled={!!pending} aria-pressed={mode === 'plan'}
          onClick={() => { switchMode('plan'); field.current?.focus() }}><Sparkles size={14}/>帮我理清需求</button>}
      </div>
    </form>
  </section>
  {ready && samples && <QuickExamples manual={manual} disabled={!!pending} draft={draft.prompt} append={prompt=>append(prompt,true)}/>}
  </>
}
