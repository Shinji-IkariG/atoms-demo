// Loaded only by the private bridge. Echo approved text so whitespace changes are observable.
import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

assert.equal(process.permission.has('child'), false)
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@openai/codex-sdk') return { shortCircuit:true, url:import.meta.url }
    return next(specifier, context)
  },
})

function record(event: string) {
  appendFileSync('trace', event + '\n')
}

async function* events(prompt: string, signal: AbortSignal) {
  const { instruction, input } = JSON.parse(prompt.split('\n').at(-1)!)
  yield { type:'turn.started' }
  // The adapter has consumed turn.started and called the bridge's onStart.
  record('started')
  if (instruction === 'hold') {
    if (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once:true }))
    record('abort')
    signal.throwIfAborted()
  }
  const text = JSON.stringify({ text:instruction + input })
  yield { type:'item.completed', item:{ type:'agent_message', text } }
  yield { type:'turn.completed' }
}

export class Codex {
  startThread() {
    return {
      runStreamed(prompt: string, { signal }: { signal: AbortSignal }) {
        record('call')
        return { events:events(prompt, signal) }
      },
    }
  }
}
