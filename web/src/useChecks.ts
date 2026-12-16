import { useEffect, useRef, useState } from 'react'
import { reopenPlan, trialSteps } from '../../shared/reopen.ts'
import type { Observation, Report, ReportInput, Reopened, Scenario } from '../../shared/checks.ts'
import type { SourceFiles, Version } from '../../shared/contracts.ts'
import { api, ProjectError } from './client.ts'

type Trial = { mode:'write' | 'read', port:MessagePort, marker:string }
type Result = { observed:Observation, matched:boolean, retained:boolean }
function probe(files: SourceFiles, scenario: Scenario | null, mobile: boolean, signal: AbortSignal, trial?:Trial): Promise<Result> {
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
    const timer = window.setTimeout(() => finish({ ...failed, result:'timeout' }), trial?.mode === 'read' ? 3200 : 7500)
    function finish(result?: Observation, matched = false, retained = false) {
      if (closed) return
      closed = true
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      port1.close()
      port2.close()
      frame.remove()
      if (result) resolve({ observed:result, matched, retained })
      else reject(signal.reason)
    }
    function cancel() { finish() }
    if (signal.aborted) return cancel()
    signal.addEventListener('abort', cancel, { once:true })
    port1.onmessage = e => {
      if (e.data?.type !== 'observation') return
      const { result, overflow, step, wrote } = e.data
      finish({ result, overflow, step, wrote }, e.data.matched === true, e.data.retained === true)
    }
    frame.onload = () => {
      if (closed) return
      if (mounted) return finish({ ...failed, result:'navigation' })
      mounted = true
      frame.contentWindow?.postMessage({
        type:'mount', files, values:{}, verify:true, steps:scenario?.steps ?? [],
        proof:trial?.mode, marker:trial?.marker,
      }, '*', trial ? [port2,trial.port] : [port2])
    }
    frame.src = '/sandbox'
    document.body.append(frame)
  })
}

// Run a separate text-entry trial with a unique sample. Its store travels on
// a dedicated channel from the first sandbox to a fresh sandbox for readback.
export async function reopen(version: Version, signal: AbortSignal, destination: Version = version): Promise<Reopened | null> {
  const original = version.scenario
  const plan = reopenPlan(original)
  if (!original || !plan) return null
  const marker = 'T' + crypto.randomUUID().slice(0, 6)
  const steps = trialSteps(original, marker)!
  const { port1, port2 } = new MessageChannel()
  try {
    const result = await probe(version.files, { ...original, steps }, false, signal, { mode:'write', port:port1, marker })
    if (result.observed.result !== 'ok') return 'inconclusive'
    if (!result.matched) return 'not-written'
    const readback: Scenario = { name:'重开', steps:[{ action:'contains', selector:reopenPlan(destination.scenario)?.target ?? plan.target, value:marker }] }
    const check = await probe(destination.files, readback, false, signal, { mode:'read', port:port2, marker })
    if (!['ok','missing','mismatch','blank'].includes(check.observed.result)) return 'inconclusive'
    if (!check.matched) return 'not-read'
    if (!check.retained) return 'not-retained'
    return check.observed.result === 'ok' ? 'ok' : 'not-visible'
  } finally {
    port1.close()
    port2.close()
  }
}

async function measure(version: Version, signal: AbortSignal): Promise<ReportInput> {
  const [desktop, mobile, previous, retention] = await Promise.all([
    probe(version.files, version.scenario, false, signal),
    probe(version.files, version.scenario, true, signal),
    version.previousScenario ? probe(version.files, version.previousScenario, false, signal) : null,
    reopen(version, signal),
  ])
  return {
    runId:crypto.randomUUID(), previousRunId:version.verification?.runId ?? null,
    checker:2, desktop:desktop.observed, mobile:mobile.observed, previous:previous?.observed ?? null, reopen:retention,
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
