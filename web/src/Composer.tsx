import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { onSaveKey, saveKey } from './ui.ts'
import { ArrowUp, LayoutTemplate, ListChecks, LoaderCircle, Paperclip, UsersRound } from 'lucide-react'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { api, explain, projectURL, recall, remember } from './client.ts'

const guides = [
  { label: '使用人群', prefix: '谁会使用它：', icon: UsersRound },
  { label: '核心功能', prefix: '需要实现的功能：', icon: ListChecks },
  { label: '界面风格', prefix: '界面风格：', icon: LayoutTemplate },
]
export function Composer({ ready }: { ready: boolean }) {
  const [draft, setDraft] = useState(() => recall('new', { prompt: '', id: '' }))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const disabled = pending || !ready || !draft.prompt.trim()
  useEffect(() => {
    if (location.hash === '#new') field.current?.focus({ preventScroll: true })
  }, [])

  function change(prompt: string) {
    const next = { prompt, id: '' }
    setDraft(next)
    remember('new', prompt ? next : null)
    setError('')
  }

  function append(text: string, checkExisting = false) {
    const current = field.current?.value ?? ''
    const start = current.indexOf(text)
    if (checkExisting && start >= 0) {
      field.current?.focus()
      const cursor = start + text.length
      field.current?.setSelectionRange(cursor, cursor)
      return
    }
    const next = current + (current && !current.endsWith('\n') ? '\n' : '') + text
    if (next.length > MAX_PROMPT) return setError('加入后将超过 ' + MAX_PROMPT + ' 字，请精简后再试。')
    change(next)
    requestAnimationFrame(() => {
      field.current?.focus()
      field.current?.setSelectionRange(next.length, next.length)
      if (field.current) field.current.scrollTop = field.current.scrollHeight
    })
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
    } catch {
      setError('无法读取文件，请选择 UTF-8 编码的文档。')
    }
  }

  async function create(e?: FormEvent) {
    e?.preventDefault()
    if (disabled) return
    setPending(true)
    setError('')
    try {
      const input = { id: draft.id || crypto.randomUUID(), prompt: draft.prompt }
      setDraft(input)
      remember('new', input)
      const project = await api.create(input)
      remember('new', null)
      location.assign(projectURL(project.id))
    } catch (error) {
      setPending(false)
      setError(explain(error))
    }
  }

  return <section className="hero" aria-labelledby="hero-title">
    <img className="art" src="/workbench.svg" width="256" height="117" alt=""/>
    <h1 id="hero-title">今天想做什么应用？</h1>
    <form className="composer" onSubmit={create} onKeyDown={e => onSaveKey(e, create)}>
      <div className="input-panel">
        <textarea ref={field} aria-label="描述你的想法" id="new" rows={3} maxLength={MAX_PROMPT}
          placeholder="说说你想为谁解决什么问题…"
          value={draft.prompt} onChange={e => change(e.target.value)} readOnly={pending}/>
        <div className="composer-bar">
          <input ref={file} type="file" accept=".txt,.md" hidden onChange={e => importFile(e.target.files?.[0])}/>
          <button type="button" className="tool" disabled={pending} title="在浏览器中读取 .txt 或 .md 文件"
            onClick={() => file.current?.click()}><Paperclip size={17}/>导入文本</button>
          <div className="create">
            {draft.prompt.length >= MAX_PROMPT - 500 && <span className="limit">{draft.prompt.length}/{MAX_PROMPT}</span>}
            <button type="submit" disabled={disabled} className="submit" aria-label="创建草稿" title={'创建草稿 (' + saveKey + ' + Enter)'}>
              {pending ? '正在创建' : '创建草稿'}
              <span>{pending ? <LoaderCircle className="spin" size={19}/> : <ArrowUp size={20} strokeWidth={2.2}/>}</span>
            </button>
          </div>
        </div>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="guides" role="group" aria-label="补充需求">
        {guides.map(({ label, prefix, icon: Icon }) =>
          <button type="button" key={label} onClick={() => append(prefix, true)} disabled={pending}>
            <Icon size={15}/>{label}
          </button>)}
      </div>
    </form>
  </section>
}
