import { useEffect, useRef, useState } from 'react'
import type { Observation, Report, ReportInput, Scenario } from '../../shared/checks.ts'
import type { SourceFiles, Version } from '../../shared/contracts.ts'
import { api, ProjectError } from './client.ts'

function probe(files: SourceFiles, scenario: Scenario | null, mobile: boolean, signal: AbortSignal): Promise<Observation> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.inert = true
    frame.tabIndex = -1
    frame.setAttribute('aria-hidden', 'true')
    frame.setAttribute('sandbox', 'allow-scripts allow-forms')
    frame.referrerPolicy = 'no-referrer'
    frame.style.cssText = 'position:fixed;top:0;left:-5000px;opacity:0;border:none;pointer-events:none'
    frame.style.width = mobile ? '360px' : '1024px'
    frame.style.height = mobile ? '780px' : '720px'
    const { port1, port2 } = new MessageChannel()
    const failed = { overflow:null, step:0, wrote:false } as const
    let mounted = false
    let closed = false
    const timer = window.setTimeout(() => finish({ ...failed, result:'timeout' }), 7500)
    function finish(result?: Observation) {
      if (closed) return
      closed = true
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      port1.close()
      port2.close()
      frame.remove()
      if (result) resolve(result)
      else reject(signal.reason)
    }
    function cancel() { finish() }
    if (signal.aborted) return cancel()
    signal.addEventListener('abort', cancel, { once:true })
    port1.onmessage = e => {
      if (e.data?.type !== 'observation') return
      const { result, overflow, step, wrote } = e.data
      finish({ result, overflow, step, wrote })
    }
    frame.onload = () => {
      if (closed) return
      if (mounted) return finish({ ...failed, result:'navigation' })
      mounted = true
      frame.contentWindow?.postMessage({
        type:'mount', files, values:{}, verify:true, steps:scenario?.steps ?? [],
      }, '*', [port2])
    }
    frame.src = '/sandbox'
    document.body.append(frame)
  })
}

async function measure(version: Version, signal: AbortSignal): Promise<ReportInput> {
  const [desktop, mobile, previous] = await Promise.all([
    probe(version.files, version.scenario, false, signal),
    probe(version.files, version.scenario, true, signal),
    version.previousScenario ? probe(version.files, version.previousScenario, false, signal) : null,
  ])
  return {
    runId:crypto.randomUUID(), previousRunId:version.verification?.runId ?? null,
    checker:1, desktop, mobile, previous,
  }
}

export function useChecks(id: string, version: Version | null, enabled: boolean, received: (id: string, report: Report) => void) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const loaded = useRef(received)
  loaded.current = received
  async function run() {
    if (!enabled || !version || controller.current || document.hidden) return
    const attempt = new AbortController()
    controller.current = attempt
    setError('')
    setPending(true)
    const signal = attempt.signal
    try {
      const input = await measure(version, signal)
      signal.throwIfAborted()
      const report = await api.verify(id, version.id, input).catch(async err => {
        // Another tab may have finished first, or the PUT response may have been lost.
        const last = (await api.version(id, version.id).catch(() => null))?.verification
        if (last && (last.runId === input.runId || (err instanceof ProjectError && err.code === 'CONFLICT'))) return last
        throw err
      })
      if (!signal.aborted) loaded.current(version.id, report)
    } catch {
      if (!signal.aborted) setError('检查未能保存。请确认连接后重新检查。')
    } finally {
      if (controller.current === attempt) { controller.current = null; setPending(false) }
    }
  }
  useEffect(() => {
    setError('')
    setPending(false)
    if (!enabled || !version) return
    let resume = !version.verification
    function visibility() {
      if (document.hidden) {
        if (controller.current) {
          resume = true
          controller.current.abort()
          controller.current = null
          setPending(false)
        }
      } else if (resume) {
        resume = false
        void run()
      }
    }
    document.addEventListener('visibilitychange', visibility)
    visibility()
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      controller.current?.abort()
      controller.current = null
    }
  }, [version?.id, version?.verification?.runId, enabled])
  return { pending, error, run }
}
