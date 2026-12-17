import { isProposal } from '../../shared/intent-view.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Job, Project, SourceFiles, Version, VersionInfo, Workspace } from '../../shared/contracts.ts'
import type { Instruction } from './Chat.tsx'
import type { Report } from '../../shared/checks.ts'
import { useAppData } from './useAppData.ts'
import { AccessError, api, explain, recall, remember } from './client.ts'

const syncError = '任务已结束，工作区尚未同步。请切回此窗口或刷新后重试。'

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
  const stream = useRef<{ id:string, apply:(job: Job) => void, reconcile:() => Promise<void>, readonly terminal?: Job } | null>(null)
  const busy = useRef(false)
  const [error, setError] = useState('')
  const [jobAccess, setJobAccess] = useState<AccessError>()
  const [reconnecting, setReconnecting] = useState(false)
  const [refreshId, reload] = useState(0)
  const [edits, setEdits] = useState<SourceFiles | null>(null)
  const changed = !!edits && !!version && (edits.js !== version.files.js || edits.css !== version.files.css || edits.html !== version.files.html)
  const key = 'pending-' + id
  const toPreview = useRef(preview)
  toPreview.current = preview
  function finish(job: Job, next: Workspace) {
    receive(next)
    if (next.active?.id !== job.id) {
      // A later build may already have replaced this result on another client.
      if (active && !past && next.active && active.id !== next.active.id) setPast(active)
      return
    }
    if (job.status !== 'complete' || job.kind !== 'build' || isProposal(job)) return
    // A reconciled build can finish before we ever render a running job.
    const followResult = pausedJob !== job.id
    // A trusted edit also matters when the mobile preview is hidden behind chat.
    const frame = document.querySelector('.studio .canvas iframe')
    const edit = frame?.getAttribute('data-edited')
    const edited = edit === 'true' || (edit === 'submitted' && (!followResult || saving || !!unsaved))
    const keepVisible = !followResult && frame?.closest('.canvas:not([inert])') && frame.getClientRects().length
    if (active && !past && (edited || keepVisible)) {
      setPast(active)
      setError(`v${next.active.number} 已完成。已保留旧版预览，请先复制未保存的输入，再点「返回当前」查看新版。刷新会丢失输入。`)
    } else if (followResult) {
      setPast(null)
      setEdits(null)
      preview('preview', true)
    }
  }
  // Both the stream and pending requests need the latest committed preview and save state.
  const finishLatest = useRef(finish)
  useLayoutEffect(() => { finishLatest.current = finish })
  // The mounted port captured historical=false. It reads the latest queue,
  // so block further writes here and keep the frame during pending saves.
  const previewQueue = past ? { ...dataQueue, waiting:false, enqueue() {} } : dataQueue
  useEffect(() => { document.title = project.title + ' · Atoms Demo' }, [project.title])
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (changed || document.querySelector(':is(.studio .canvas, .standalone) iframe[data-form-draft="true"]')) e.preventDefault()
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [changed])
  useEffect(() => {
    setJobAccess(undefined)
    setReconnecting(false)
    setError(message => message === syncError ? '' : message)
    if (!running) return
    const jobId = running.id
    const source = api.watch(id, jobId)
    let alive = true
    let checking = false
    let syncing = false
    let terminal: Job | undefined
    let blocked = false
    function pause(error: AccessError) {
      blocked = true
      source.close()
      setReconnecting(false)
      setJobAccess(error)
    }
    let failures = 0
    const current = { id:jobId, apply, reconcile, get terminal() { return terminal } }
    stream.current = current

    // Once a terminal snapshot arrives, retry only the read that can lag behind it.
    async function sync(job: Job) {
      if (!alive || syncing) return
      syncing = true
      try {
        const next = await api.workspace(id)
        if (!alive) return
        const saved = next.jobs.find(j => j.id === jobId)
        if (!saved || saved.status !== job.status) throw Error('Stale workspace')
        finishLatest.current(saved, next)
      } catch (error) {
        if (!alive) return
        syncing = false
        if (error instanceof AccessError) return pause(error)
        blocked = false
        setJobAccess(undefined)
        if (++failures >= 4) {
          window.clearInterval(timer)
          setReconnecting(false)
          setError(message => message || syncError)
        } else setReconnecting(true)
      }
    }
    async function reconcile() {
      if (!alive) return
      if (terminal) return sync(terminal)
      if (checking) return
      checking = true
      try { apply(await api.job(id, jobId)) }
      catch (error) {
        if (!alive || terminal) return
        if (error instanceof AccessError) return pause(error)
        if (!blocked) setReconnecting(true)
      }
      finally { checking = false }
    }
    function resume() {
      if (!document.hidden) void reconcile()
    }
    function apply(job: Job) {
      if (!alive || terminal || job?.id !== jobId || !Array.isArray(job.events) ||
        !['running','complete','failed','stopped'].includes(job.status)) return
      blocked = false
      setJobAccess(undefined)
      setReconnecting(false)
      if (job.status === 'running') {
        setWorkspace(prev => {
          const current = prev.jobs.find(j => j.id === jobId)
          if (current?.status !== 'running' || current.events.length >= job.events.length) return prev
          return { ...prev, jobs:prev.jobs.map(j => j === current ? job : j) }
        })
        return
      }
      terminal = job
      source.close()
      void sync(job)
    }
    source.onmessage = e => {
      if (!alive || terminal) return
      try { apply(JSON.parse(e.data)) }
      catch { setReconnecting(true) }
    }
    source.onerror = () => { if (alive && !terminal) setReconnecting(true) }
    const timer = window.setInterval(() => { if (!blocked) void reconcile() }, 2500)
    window.addEventListener('focus', resume)
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      alive = false
      stream.current = null
      source.close()
      window.clearInterval(timer)
      window.removeEventListener('focus', resume)
      window.removeEventListener('online', resume)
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
        const saved = next?.jobs.find(j => j.id === requestId)
        if (next && saved) {
          finishLatest.current(saved, next)
          return
        }
        if (next?.jobs.some(j => j.status === 'running')) receive(next)
        throw err
      }
      if (job.id !== requestId) throw Error(syncError)
      if (job.status !== 'running') {
        const next = await api.workspace(id)
        const saved = next.jobs.find(j => j.id === requestId)
        if (!saved || saved.status !== job.status) throw Error(syncError)
        finishLatest.current(saved, next)
        return
      }
      remember(key, null)
      setWorkspace(prev => ({ ...prev, jobs:[...prev.jobs.filter(j => j.id !== job.id),job] }))
    })
  }
  function stop() {
    const current = stream.current
    if (!current || current.id !== running?.id) return
    if (current.terminal) return void current.reconcile()
    void action(async () => {
      try { current.apply(await api.stop(id, current.id)) }
      catch (err) {
        if (stream.current !== current || current.terminal) return
        void current.reconcile()
        throw err
      }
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
      // Read the live frame after loading the version so edits during the request are protected too.
      const frame = document.querySelector('.studio .canvas iframe')
      if (frame?.getAttribute('data-edited') === 'true' &&
        !confirm('预览中有未保存的输入。确定放弃输入并切换版本吗？取消将保留当前输入。')) return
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
      const watching = stream.current
      const next = await api.workspace(id)
      if (watching && (watching !== stream.current || watching.terminal)) {
        if (watching === stream.current) void watching.reconcile()
        return
      }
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
    jobAccess, retryJob:() => void stream.current?.reconcile(),
    changed, unsaved, edits, setEdits, saveCode, action,
  }
}
