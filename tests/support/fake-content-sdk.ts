// Preloaded only in the private bridge child. Exercise the real SDK adapter,
// including its tool-event guard, without loading the actual SDK package.
import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { CONTENT_TIMEOUT } from '../../shared/limits.ts'

assert.equal(process.permission.has('child'), false)
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@openai/codex-sdk') return { shortCircuit: true, url: import.meta.url }
    return next(specifier, context)
  },
})

let deadline: AbortController
const timeout = AbortSignal.timeout
AbortSignal.timeout = ms => {
  if (ms !== CONTENT_TIMEOUT) return timeout(ms)
  deadline = new AbortController()
  return deadline.signal
}

export class Codex {
  constructor(options: { config: { features: Record<string, boolean> } }) {
    const { features } = options.config
    for (const key of ['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'browser_use',
      'in_app_browser', 'image_generation', 'view_image', 'js_repl', 'multi_agent']) {
      assert.equal(features[key], false)
    }
  }

  startThread(options: Record<string, unknown>) {
    assert.equal(options.sandboxMode, 'read-only')
    assert.equal(options.networkAccessEnabled, false)
    assert.equal(options.webSearchMode, 'disabled')
    assert.equal(options.approvalPolicy, 'never')
    return {
      runStreamed(prompt: string, { signal }: { signal: AbortSignal }) {
        appendFileSync('calls', 'call\n')
        return { events: events(prompt, signal) }
      },
    }
  }
}

async function* events(prompt: string, signal: AbortSignal) {
  yield { type: 'turn.started' }
  if (prompt.includes('fixture-hold') || prompt.includes('fixture-timeout')) {
    if (prompt.includes('fixture-timeout')) deadline.abort()
    if (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
    appendFileSync('calls', 'abort\n')
    signal.throwIfAborted()
  }
  if (prompt.includes('fixture-login')) throw Error('401 not logged in ' + prompt)
  if (prompt.includes('fixture-tool')) yield { type: 'item.started', item: { type: 'mcp_tool_call' } }
  const text = prompt.includes('fixture-invalid') ? 'private-output 401 {' : '{"text":"done"}'
  yield { type: 'item.completed', item: { type: 'agent_message', text } }
  yield { type: 'turn.completed' }
}
