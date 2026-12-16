import { useEffect, useRef, useState } from 'react'
import { Check, FilePenLine, LoaderCircle, Hammer, ListChecks, RotateCcw } from 'lucide-react'
import type { Mode, Project } from '../../shared/contracts.ts'
import { MAX_PROMPT, MAX_TITLE } from '../../shared/limits.ts'
import { api, explain, ProjectError, projectURL, recall, remember } from './client.ts'
import { onSaveKey, saveKey } from './ui.ts'
import './draft-actions.css'

function fields(project: Project) {
  return { title: project.title, prompt: project.prompt, revision: project.revision }
}

type Props = {
  project: Project, onSave: (project: Project) => void, running: boolean,
  manual?: boolean, launch?: (mode: Mode, p: Project) => Promise<void>,
}
export function Brief({ project: base, onSave, launch, running, manual }: Props) {
  const [local, setLocal] = useState(() => recall(base.id, fields(base)))
  const copyKey = 'copy-' + base.id
  const copy = useRef(recall(copyKey, { signature:'', id:'' }))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const dirty = local.title !== base.title || local.prompt !== base.prompt
  const stale = conflict || (dirty && local.revision !== base.revision)
  const valid = local.title.trim() && local.prompt.trim()
  const disabled = !valid || !dirty || pending || running

  useEffect(() => {
    document.title = base.title + ' · Atoms Demo'
  }, [base.title])

  function change(input: Partial<Pick<Project, 'title' | 'prompt'>>) {
    const next = { ...local, ...input }
    if (!dirty) next.revision = base.revision
    setLocal(next)
    remember(base.id, next.title === base.title && next.prompt === base.prompt ? null : next)
    setError('')
  }

  async function save(mode?: Mode) {
    if (pending || running || !valid || (!mode && !dirty) || (mode && stale)) return
    setError('')
    setPending(true)
    try {
      if (stale) {
        const signature = JSON.stringify([local.title.trim(), local.prompt.trim()])
        if (copy.current.signature !== signature) copy.current = { signature, id:crypto.randomUUID() }
        remember(copyKey, copy.current)
        const other = await api.create({ id:copy.current.id, prompt:local.prompt, title:local.title })
        remember(copyKey, null)
        remember(base.id, null)
        location.replace(projectURL(other.id))
        return
      }
      const updated = dirty ? await api.update(base.id, local) : base
      onSave(updated)
      setLocal(fields(updated))
      remember(base.id, null)
      if (mode === 'plan') remember('review-' + updated.id, true)
      if (mode) await launch?.(mode, updated)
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
    remember(copyKey, null)
    location.reload()
  }

  return <form className="brief" onKeyDown={e => onSaveKey(e, () => save())} onSubmit={e => { e.preventDefault(); void save() }}>
        <div className="section-bar">
          <h2><FilePenLine size={18}/>项目需求</h2>
          <span className="save-state" role="status">
            {pending ? '正在保存' : dirty ? '未保存' : <><Check size={15}/>已保存</>}
          </span>
        </div>
        <label>项目名称
          <input value={local.title} maxLength={MAX_TITLE} onChange={e => change({ title: e.target.value })} readOnly={pending || running}/>
        </label>
        <label className="description">需求描述
          <textarea value={local.prompt} maxLength={MAX_PROMPT} readOnly={pending || running} onChange={e => change({ prompt: e.target.value })}/>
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
        {manual && <p className="manual-brief">手动模式可保存需求，暂不生成应用。<a className="link" href="/#trial-heading" target="_blank" rel="noopener noreferrer">体验示例应用</a></p>}
        {launch && <div className="draft-build">
          <button type="button" className="tool" disabled={!valid || stale || pending || running} onClick={() => save('build')}><Hammer size={16}/>直接构建</button>
          <button type="button" className="primary" disabled={!valid || stale || pending || running} onClick={() => save('plan')}><ListChecks size={16}/>先看方案</button>
        </div>}
      </form>
}
