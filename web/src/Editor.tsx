import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, FilePenLine, LoaderCircle, Monitor, RotateCcw } from 'lucide-react'
import type { Project } from '../../shared/contracts.ts'
import { MAX_PROMPT, MAX_TITLE } from '../../shared/limits.ts'
import { api, explain, ProjectError, projectURL, recall, remember } from './client.ts'
import { onSaveKey, saveKey } from './ui.ts'

function fields(project: Project) {
  return { title: project.title, prompt: project.prompt, revision: project.revision }
}

export function Editor({ project }: { project: Project }) {
  const [base, setBase] = useState(project)
  const [local, setLocal] = useState(() => recall(project.id, fields(project)))
  const copyID = useRef('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const dirty = local.title !== base.title || local.prompt !== base.prompt
  const stale = conflict || (dirty && local.revision !== base.revision)
  const valid = local.title.trim() && local.prompt.trim()
  const disabled = !valid || !dirty || pending

  useEffect(() => {
    document.title = base.title + ' · Atoms Demo'
  }, [base.title])

  function change(input: Partial<Pick<Project, 'title' | 'prompt'>>) {
    copyID.current = ''
    const next = { ...local, ...input }
    if (!dirty) next.revision = base.revision
    setLocal(next)
    remember(base.id, next.title === base.title && next.prompt === base.prompt ? null : next)
    setError('')
  }

  async function save() {
    if (disabled) return
    setError('')
    setPending(true)
    try {
      if (stale) {
        copyID.current ||= crypto.randomUUID()
        const other = await api.create({ id: copyID.current, prompt: local.prompt, title: local.title })
        remember(base.id, null)
        location.replace(projectURL(other.id))
        return
      }
      const updated = await api.update(base.id, local)
      setBase(updated)
      setLocal(fields(updated))
      remember(base.id, null)
    } catch (e) {
      if (e instanceof ProjectError && e.code === 'CONFLICT') setConflict(true)
      else setError(explain(e))
    } finally {
      setPending(false)
    }
  }

  function discard() {
    if (!confirm('放弃这次未保存的更改，重新载入已保存的需求？')) return
    remember(base.id, null)
    location.reload()
  }

  return <main className="studio" onKeyDown={e => onSaveKey(e, save)}>
    <header className="studio-nav">
      <a className="text-link" href="/projects"><ArrowLeft size={17}/>项目</a>
      <span className="rule"/>
      <h1>{base.title}</h1>
      <span className="state">草稿</span>
      <span className="save-state" role="status">
        {pending ? '正在保存' : dirty ? '未保存' : <><Check size={15}/>已保存</>}
      </span>
    </header>
    <div className="studio-body">
      <form className="brief" onSubmit={e => { e.preventDefault(); void save() }}>
        <h2><FilePenLine size={18}/>项目需求</h2>
        <label>项目名称
          <input value={local.title} maxLength={MAX_TITLE} onChange={e => change({ title: e.target.value })} readOnly={pending}/>
        </label>
        <label className="description">需求描述
          <textarea value={local.prompt} maxLength={MAX_PROMPT} readOnly={pending} onChange={e => change({ prompt: e.target.value })}/>
        </label>
        <div className="small">{local.prompt.length} / {MAX_PROMPT}</div>
        {stale && <p className="warning" role="alert">此项目已在其他页面更新。可以把当前输入另存为新项目，或放弃更改并加载最新内容。</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {!valid && <p className="error" role="alert">项目名称和需求描述都不能为空。</p>}
        <div className="editor-bar">
          {dirty && <button className="tool" onClick={discard} disabled={pending} type="button"><RotateCcw size={15}/>放弃更改</button>}
          <button className="primary" type="submit" disabled={disabled} title={saveKey + ' + Enter'}>
            {pending && <LoaderCircle className="spin" size={16}/>}{stale ? '另存为新项目' : '保存更改'}
          </button>
        </div>
      </form>
      <section className="stage" aria-label="应用预览">
        <h2><Monitor size={18}/>应用预览</h2>
        <div className="preview-empty">
          <img src="/workbench.svg" width="172" height="78" alt=""/>
          <h3>还没有可预览的应用</h3>
          <p>当前工作区仅保存需求草稿，尚未接入 AI 生成。</p>
        </div>
      </section>
    </div>
  </main>
}
