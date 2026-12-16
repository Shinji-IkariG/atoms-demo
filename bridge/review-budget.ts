import type { BuildPhase } from '../shared/contracts.ts'
import { JOB_TIMEOUT } from '../shared/limits.ts'

const BRIDGE_TIMEOUT = JOB_TIMEOUT - 3_000
// Leave room for the SDK to exit and for a validated result to reach the server.
const RETURN_WINDOW = 20_000
const MIN_TURN = 10_000

export class ReviewBudgetExceeded extends Error {}

export function generationBudget(parent: AbortSignal, now = () => performance.now()) {
  const hardAt = now() + BRIDGE_TIMEOUT
  const reviewAt = hardAt - RETURN_WINDOW
  const elapsed = new AbortController()
  const signal = AbortSignal.any([parent, AbortSignal.timeout(BRIDGE_TIMEOUT), elapsed.signal])
  let previous: BuildPhase | undefined

  function check() {
    // The clock can reach the deadline before the timer's callback gets a turn.
    if (!signal.aborted && now() >= hardAt) elapsed.abort(new DOMException('Job timeout', 'TimeoutError'))
    signal.throwIfAborted()
  }

  async function run(phase: BuildPhase, execute: (signal: AbortSignal) => Promise<string>) {
    check()
    // A first design selects a studio. A repair directly after compose fixes invalid
    // source. Neither has a usable fallback, unlike a second plan or a critic's patch.
    const correction = phase === 'repair' && previous === 'review'
    const optional = phase === 'review' || (phase === 'design' && previous === 'discovery') || correction
    if (!optional) {
      const result = await execute(signal)
      check()
      previous = phase
      return result
    }

    // Reserve a full independent review even if the correction stalls.
    const turnAt = correction ? reviewAt - MIN_TURN : reviewAt
    const remaining = Math.floor(turnAt - now())
    if (remaining < MIN_TURN) throw new ReviewBudgetExceeded()
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(new ReviewBudgetExceeded()), remaining)
    const turn = AbortSignal.any([signal, timeout.signal])
    const checkTurn = () => {
      check()
      // A completed correction exactly on the boundary still leaves a full
      // review turn, but once the timer fires even late SDK success is discarded.
      const finishedAt = now()
      if (timeout.signal.aborted || (correction ? finishedAt > turnAt : finishedAt >= turnAt)) {
        throw new ReviewBudgetExceeded()
      }
    }
    let result: string
    try {
      // Do not race an in-flight SDK against a timer: wait for its cleanup even on abort.
      result = await execute(turn)
    } catch (error) {
      checkTurn()
      throw error
    } finally {
      clearTimeout(timer)
    }
    checkTurn()
    previous = phase
    return result
  }

  return { signal, run, check }
}
