import { isProposal } from '../../shared/intent-view.ts'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Job, Project, SourceFiles, Version, VersionInfo, Workspace } from '../../shared/contracts.ts'
import type { Instruction } from './Chat.tsx'
import type { Report } from '../../shared/checks.ts'
import { useAppData } from './useAppData.ts'
import { api, explain, recall, remember } from './client.ts'

export function useWorkspace(initial: Workspace, preview: (target?: 'preview' | 'checks', completed?: boolean) => void) {
  const [workspace, setWorkspace] = useState(initial)
  const { project, active, jobs } = workspace
  const id = project.id
  const running = jobs.find(job => job.status === 'running')
  const [pausedJob, setPausedJob] = useState<string>()
  const following = !!running && pausedJob !== running.id
  function setFollowing(enabled: boolean) {
    if (running) setPausedJob(enabled ? undefined : running.id)
  }
  const [acknowledged, acknowledge] = useState<Job | null>(null)
  const [past, setPast] = useState<Version | null>(null)
  const version = past ?? active
  const [pending, setPending] = useState(false)
  const dataQueue = useAppData(workspace, data => setWorkspace(prev =>
    data.revision >= prev.data.revision ? { ...prev, data } : prev), receive)
  const saving = dataQueue.status === 'saving'
  const unsaved = dataQueue.unsaved
  function receive(next: Workspace) {
    const pending = recall('pending-' + id, { id:'', fromComposer:false })
    const accepted = next.jobs.find(j => j.id === pending.id)
    if (accepted) {
      remember('pending-' + id, null)
      setError('')
      if (pending.fromComposer) acknowledge(accepted)
    }
    setWorkspace(prev => prev.data.revision > next.data.revision ? { ...next, data:prev.data } : next)
  }
  function recordCheck(versionId: string, verification: Report) {
    function attach<T extends VersionInfo>(v: T) {
      return v.id === versionId ? { ...v, verification } : v
    }
    setWorkspace(ws => ({ ...ws, active:ws.active && attach(ws.active), versions:ws.versions.map(attach) }))
    setPast(prev => prev && attach(prev))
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
  // Keep the event stream connected when the user changes views.
  const finish = useEffectEvent((job: Job, next: Workspace) => {
    receive(next)
    if (job.status !== 'complete' || job.kind !== 'build' || isProposal(job) || next.active?.id !== job.id) return
    if (following) {
      setPast(null)
      setEdits(null)
      preview('preview', true)
      return
    }
    // A mobile user can return to chat with a half-filled form under another tab.
    // Preserve that frame without reading or persisting its values.
    const frame = document.querySelector('.studio .canvas iframe')
    if (active && !past && (frame?.getAttribute('data-edited') === 'true' ||
      (frame?.closest('.canvas:not([inert])') && frame.getClientRects().length))) {
      setPast(active)
      setError(`v${next.active.number} 已完成。已保留旧版预览，请先复制未保存的输入，再点「返回当前」查看新版。刷新会丢失输入。`)
    }
  })
  // The mounted port captured historical=false. It reads the latest queue,
  // so block further writes here and keep the frame during pending saves.
  const previewQueue = past ? { ...dataQueue, waiting:false, enqueue() {} } : dataQueue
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
    let checking = false
    let finalizing = false
    // An open SSE connection can silently miss the last snapshot. Both GETs
    // use the client's 12-second timeout. Never replay the generation request.
    async function reconcile() {
      if (!alive || checking || finalizing) return
      checking = true
      try { await apply(await api.job(id, jobId)) }
      catch { if (alive && !finalizing) setReconnecting(true) }
      finally { checking = false }
    }
    function resume() {
      if (!document.hidden) void reconcile()
    }
    async function apply(job: Job) {
      if (!alive || finalizing || job.id !== jobId) return
      setReconnecting(false)
      if (job.status === 'running') {
        setWorkspace(prev => {
          const current = prev.jobs.find(j => j.id === jobId)
          if (current?.status !== 'running' || current.events.length >= job.events.length) return prev
          return { ...prev, jobs:prev.jobs.map(j => j === current ? job : j) }
        })
        return
      }
      finalizing = true
      source.close()
      try {
        const next = await api.workspace(id)
        if (!alive) return
        finish(job, next)
      } catch {
        finalizing = false
        if (alive) setReconnecting(true)
      }
    }
    source.onmessage = e => { void apply(JSON.parse(e.data)) }
    source.onerror = () => { if (alive && !finalizing) setReconnecting(true) }
    const timer = window.setInterval(reconcile, 2500)
    window.addEventListener('focus', reconcile)
    window.addEventListener('online', reconcile)
    document.addEventListener('visibilitychange', resume)
    return () => {
      alive = false
      source.close()
      window.clearInterval(timer)
      window.removeEventListener('focus', reconcile)
      window.removeEventListener('online', reconcile)
      document.removeEventListener('visibilitychange', resume)
    }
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
  async function send(item: Instruction, p = project, fromComposer = false, stagedId?: string) {
    if (running || past || changed || saving || unsaved) return false
    return action(async () => {
      const value = { ...item, baseId:p.activeId, revision:p.revision }
      const hash = JSON.stringify(value)
      const prior = recall(key, { hash:'', id:'' })
      const requestId = stagedId ?? (prior.hash === hash ? prior.id : crypto.randomUUID())
      remember(key, { hash, id: requestId, fromComposer })
      if (item.kind === 'build') dataQueue.expectBuild(requestId, p.activeId)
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
      }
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
  async function view(item: VersionInfo, target: 'preview' | 'checks' = 'preview') {
    if (changed) { setError('请先保存或还原代码，再切换预览。'); return false }
    if (saving) { setError('正在保存数据，请稍后切换版本。'); return false }
    if (unsaved) { setError('数据未保存，请先处理保存失败的内容。'); return false }
    return action(async () => {
      const before = dataQueue.epoch.current
      const fresh = active?.id === item.id ? await api.workspace(id) : null
      const old = fresh?.active?.id === item.id ? null : await api.version(id, item.id)
      if (before !== dataQueue.epoch.current) { setError('刚刚收到新的应用数据，请保存后再切换。'); return }
      if (fresh) { receive(fresh); reload(n => n+1) }
      setPast(old)
      setEdits(null)
      toPreview.current(target)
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
      const before = dataQueue.epoch.current
      const next = await api.workspace(id)
      if (before !== dataQueue.epoch.current) { setError('刷新期间收到新的数据，已保留最新输入。'); return }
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
    workspace, following, setFollowing, recordCheck, acknowledged, project, active, past, version, pending, running, error, setError,
    send, stop, view, restore, applyProject, refresh, refreshId, saving, dataQueue:previewQueue, reconnecting,
    changed, unsaved, edits, setEdits, saveCode, action,
  }
}
