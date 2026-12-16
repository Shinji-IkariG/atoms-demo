import { useEffect, useRef, useState } from 'react'
import type { AppState, SaveState, Workspace } from '../../shared/contracts.ts'
import { api, explain, ProjectError, recall, remember } from './client.ts'

type Values = AppState['values']
type Batch = { first: SaveState, latest?: Values, build?: string, conflict?: boolean }
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

// PostgreSQL jsonb may reorder object keys, including nested ones.
function snapshot(values: Values) {
  return JSON.stringify(values, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value)
}

// A frame only emits snapshots. Keep both the unacknowledged write and the
// newest snapshot on the project until their revisions have been confirmed.
export function useAppData(workspace: Workspace, onSaved: (data: AppState) => void, receive: (ws: Workspace) => void) {
  const id = workspace.project.id
  const key = 'writes-' + id
  const [restored] = useState(() => {
    const batch = recall<Batch | null>(key, null)
    if (!batch || batch.conflict) return batch
    // Quota can leave the snapshot intact without its conflict marker.
    const { first, build } = batch
    const { project, data } = workspace
    const staleVersion = project.activeId !== first.versionId && project.activeId !== build
    // A lost response can leave an already accepted first write in the queue.
    const accepted = data.revision === first.revision + 1 && snapshot(data.values) === snapshot(first.values)
    if (staleVersion || (data.revision !== first.revision && !accepted)) batch.conflict = true
    return batch
  })
  const queue = useRef<Batch | null>(restored)
  const follows = 'follow-' + id
  const upcoming = useRef(recall<{ id:string, baseId:string | null } | null>(follows, null))
  const epoch = useRef(0)
  function expectBuild(requestId: string, baseId: string | null) {
    upcoming.current = { id:requestId, baseId }
    remember(follows, upcoming.current)
  }
  const busy = useRef(false)
  const acknowledged = useRef(workspace.data.revision)
  const current = useRef(workspace)
  current.current = workspace
  const [status, setStatus] = useState<SaveStatus>(restored ? 'error' : 'idle')
  const [failure, setFailure] = useState(restored ? '上次保存尚未确认，请重试或下载暂存。' : '')
  const [unsaved, setUnsaved] = useState<Values | null>(restored?.latest ?? restored?.first.values ?? null)
  const [recovering, setRecovering] = useState(!!restored)
  const [source, setSource] = useState<string | null>(restored?.first.versionId ?? null)

  const [memoryOnly, setMemoryOnly] = useState(false)
  function persist(batch: Batch | null) {
    queue.current = batch
    const stored = remember(key, batch)
    // A rejected setItem leaves the previous snapshot readable on reload.
    if (batch && !stored) remember(key, null)
    setMemoryOnly(!!batch && !stored)
  }
  function retry() {
    if (queue.current && memoryOnly) persist(queue.current)
    return flush()
  }
  function discard() {
    persist(null)
    setSource(null)
    setUnsaved(null)
    setFailure('')
    setRecovering(false)
    setStatus('idle')
  }
  async function write(batch: Batch): Promise<AppState> {
    const input = batch.first
    const next = batch.build
    // Only follow our own pending build. Keep the same revision in the PUT so
    // a concurrent data edit in another tab always wins over a stale snapshot.
    if (next && current.current.project.activeId === next) {
      return api.save(id, { ...input, versionId:next })
    }
    try { return await api.save(id, input) }
    catch (error) {
      if (!(error instanceof ProjectError) || error.code !== 'CONFLICT' || !next) throw error
      const ws = await api.workspace(id)
      if (ws.project.activeId !== next || !ws.jobs.some(j => j.id === next && j.baseId === input.versionId)) throw error
      const saved = await api.save(id, { ...input, versionId:next })
      if (current.current.project.activeId === input.versionId && !current.current.jobs.some(j => j.id === next)) receive(ws)
      return saved
    }
  }
  async function flush() {
    if (busy.current || !queue.current) return
    busy.current = true
    setStatus('saving')
    setUnsaved(null)
    setFailure('')
    try {
      while (queue.current) {
        const batch = queue.current
        const saved = await write(batch)
        acknowledged.current = saved.revision
        onSaved(saved)
        persist(batch.latest ? { first:{ ...batch.first, revision:saved.revision, values:batch.latest }, build:batch.build } : null)
      }
      setSource(null)
      setRecovering(false)
      setStatus('saved')
    } catch (error) {
      const batch = queue.current
      // Only mark a terminal conflict after write has tried our own build.
      if (batch && error instanceof ProjectError && error.code === 'CONFLICT' && !batch.conflict) {
        batch.conflict = true
        // A metadata-only update must never evict the same values on quota failure.
        if (remember(key, batch)) setMemoryOnly(false)
      }
      setUnsaved(batch?.latest ?? batch?.first.values ?? null)
      setFailure(explain(error))
      setStatus('error')
    } finally { busy.current = false }
  }
  function enqueue(versionId: string, initialRevision: number, values: Values) {
    epoch.current++
    const batch = queue.current
    if (batch) {
      batch.latest = values
      persist(batch)
      if (!busy.current) setUnsaved(values)
      return
    }
    const own = upcoming.current
    const build = own?.baseId === versionId ? own.id : undefined
    const revision = Math.max(acknowledged.current, initialRevision)
    persist({ first:{ versionId, revision, values }, build })
    setSource(versionId)
    void flush()
  }
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => { if (queue.current) e.preventDefault() }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [])
  useEffect(() => {
    if (status !== 'saved') return
    const timer = setTimeout(() => setStatus('idle'), 2000)
    return () => clearTimeout(timer)
  }, [status])
  const waiting = recovering || (!!source && source !== workspace.active?.id)
  const conflict = !!queue.current?.conflict
  return { conflict, epoch, expectBuild, enqueue, status, unsaved, failure, memoryOnly, retry, discard, waiting }
}
