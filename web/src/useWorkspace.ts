import { useEffect, useRef, useState } from 'react'
import type { Job, Project, SourceFiles, Version, VersionInfo, Workspace } from '../../shared/contracts.ts'
import type { Instruction } from './Chat.tsx'
import { useAppData } from './useAppData.ts'
import { api, explain, recall, remember } from './client.ts'

export function useWorkspace(initial: Workspace, preview: () => void) {
  const [workspace, setWorkspace] = useState(initial)
  const { project, active, jobs } = workspace
  const id = project.id
  const running = jobs.find(job => job.status === 'running')
  const [past, setPast] = useState<Version | null>(null)
  const version = past ?? active
  const [pending, setPending] = useState(false)
  const dataQueue = useAppData(workspace, data => setWorkspace(prev =>
    data.revision >= prev.data.revision ? { ...prev, data } : prev))
  const saving = dataQueue.status === 'saving'
  const unsaved = dataQueue.unsaved
  function receive(next: Workspace) {
    setWorkspace(prev => prev.data.revision > next.data.revision ? { ...next, data:prev.data } : next)
  }
  const busy = useRef(false)
  const [error, setError] = useState('')
  const [reconnecting, setReconnecting] = useState(false)
  const [refreshId, reload] = useState(0)
  const [edits, setEdits] = useState<SourceFiles | null>(null)
  const changed = !!edits && !!version && (edits.js !== version.files.js || edits.css !== version.files.css || edits.html !== version.files.html)
  const key = 'pending-' + id
  const toPreview = useRef(preview)
  toPreview.current = preview
  useEffect(() => { document.title = project.title + ' · Atoms Demo' }, [project.title])
  useEffect(() => {
    if (!changed) return
    const guard = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [changed])
  useEffect(() => {
    if (!running) return
    const jobId = running.id
    const source = api.watch(id, jobId)
    let alive = true
    let retry: number | undefined
    let finalizing = false
    function fallback() {
      if (!alive || retry || finalizing) return
      setReconnecting(true)
      retry = window.setTimeout(async () => {
        retry = undefined
        if (!alive) return
        try { await apply(await api.job(id, jobId)) } catch { fallback() }
        if (alive && source.readyState !== EventSource.OPEN) fallback()
      }, 1800)
    }
    async function apply(job: Job) {
      if (!alive || finalizing || job.id !== jobId) return
      setReconnecting(false)
      if (job.status === 'running') {
        setWorkspace(prev => ({ ...prev, jobs: prev.jobs.map(j => j.id === jobId && j.events.length <= job.events.length ? job : j) }))
        return
      }
      finalizing = true
      source.close()
      try {
        const next = await api.workspace(id)
        if (!alive) return
        receive(next)
        if (job.status === 'complete' && job.kind === 'build') {
          setPast(null)
          setEdits(null)
          toPreview.current()
        }
      } catch { finalizing = false; fallback() }
    }
    source.onmessage = e => { void apply(JSON.parse(e.data)) }
    source.onerror = fallback
    return () => { alive = false; source.close(); window.clearTimeout(retry) }
  }, [id, running?.id])

  function applyProject(p: Project) { setWorkspace(prev => ({ ...prev, project:p })) }
  function done() { busy.current=false; setPending(false) }
  async function action(fn: () => Promise<void>) {
    if (busy.current) return false
    setError('')
    busy.current = true
    setPending(true)
    try { await fn(); return true }
    catch (e) { setError(explain(e)); return false }
    finally { done() }
  }
  async function send(item: Instruction, p = project, fromComposer = false) {
    if (running || past || changed || saving || unsaved) return false
    return action(async () => {
      const value = { ...item, baseId:p.activeId, revision:p.revision }
      const hash = JSON.stringify(value)
      const prior = recall(key, { hash:'', id:'' })
      const requestId = prior.hash === hash ? prior.id : crypto.randomUUID()
      remember(key, { hash, id: requestId, fromComposer })
      if (item.kind === 'build') dataQueue.upcoming.current = requestId
      let job: Job
      try { job = await api.start(id, { ...value, id: requestId }) }
      catch (err) {
        // A response can be lost after the database commits. Reconcile before asking for a retry.
        const next = await api.workspace(id).catch(() => null)
        if (next?.jobs.some(j => j.id === requestId)) {
          receive(next)
          remember(key, null)
          return
        }
        if (next?.jobs.some(j => j.status === 'running')) receive(next)
        throw err
      } finally { dataQueue.upcoming.current = null }
      remember(key, null)
      if (job.status !== 'running') receive(await api.workspace(id))
      else setWorkspace(prev => ({ ...prev, jobs:[...prev.jobs.filter(j => j.id !== job.id),job] }))
    })
  }
  function stop() {
    if (running) void action(async () => {
      await api.stop(id, running.id)
      receive(await api.workspace(id))
      setReconnecting(false)
    })
  }
  async function view(item: VersionInfo) {
    if (changed) { setError('请先保存或还原代码，再切换预览。'); return false }
    if (saving) { setError('正在保存数据，请稍后切换版本。'); return false }
    if (unsaved) { setError('数据未保存，请先处理保存失败的内容。'); return false }
    return action(async () => {
      const old = active?.id === item.id ? null : await api.version(id, item.id)
      setPast(old)
      setEdits(null)
      toPreview.current()
    })
  }
  async function restore() {
    if (!past || !active || running || saving || changed || unsaved) return
    const v = past
    await action(async () => {
      receive(await api.restore(id, v.id, active.id))
      setPast(null)
      setEdits(null)
      reload(n => n+1)
      toPreview.current()
    })
  }
  async function saveCode() {
    if (!active || !edits || !changed || running || past || saving || unsaved) return
    const files = edits
    const editKey = 'edit-' + active.id
    const signature = JSON.stringify(files)
    const prior = recall(editKey, { signature:'', id:'' })
    const requestId = prior.signature === signature ? prior.id : crypto.randomUUID()
    await action(async () => {
      remember(editKey, { signature, id: requestId })
      const next = await api.edit(id, { baseId:active.id, id:requestId, files })
      remember(editKey, null)
      receive(next)
      setEdits(null)
      toPreview.current()
    })
  }
  async function refresh() {
    if (unsaved && !confirm('应用数据尚未保存。放弃这次数据更改并重新载入吗？')) return
    if (saving || (changed && !unsaved)) { setError('请先完成保存，再刷新预览。'); return }
    await action(async () => {
      const next = await api.workspace(id)
      if (changed && next.active?.id !== active?.id) {
        setError('当前版本已变更。请先下载或还原代码，再重新载入。')
        return
      }
      receive(next)
      if (next.active?.id === past?.id) setPast(null)
      dataQueue.discard()
      reload(x => x+1)
    })
  }
  return {
    workspace, setWorkspace, project, active, past, version, pending, running, error, setError,
    send, stop, view, restore, applyProject, refresh, refreshId, saving, dataQueue, reconnecting,
    changed, unsaved, edits, setEdits, saveCode, action,
  }
}
