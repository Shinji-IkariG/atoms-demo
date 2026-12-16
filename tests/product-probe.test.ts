import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { chromium } from '@playwright/test'
import type { Scenario } from '../shared/checks.ts'
import { probeProduct } from '../scripts/product-probe.ts'

const files = {
  html:'<form><input required id="draft"><button type="submit">排期</button></form><section></section>',
  css:'section { width:500px }',
  js:`document.querySelector('form').onsubmit = event => {
    event.preventDefault()
    if (!event.defaultPrevented || !event.submitter) return
    const text = document.querySelector('input').value
    appStore.set('calendar', [text])
    document.querySelector('section').textContent = text
  }`,
}
const scenario: Scenario = { name:'稿件排期', steps:[
  { action:'fill', selector:'#draft', value:'虚构客户春季脚本' },
  { action:'click', selector:'button', value:'' },
  { action:'contains', selector:'section', value:'虚构客户春季脚本' },
] }
const ok = { result:'ok', overflow:false, wrote:true, step:3 }
const expected = { desktop:ok, mobile:{ ...ok, overflow:true } }

// Execute only the trusted parent callback. The frame is a channel peer,
// never a JS interpreter for files.js.
function fixture(t: TestContext, reply: ((width:number) => object) | null) {
  const state = { closed:0, contexts:0, removed:0 }
  let width = 0
  const document = {
    createElement(tag:string) {
      assert.equal(tag, 'iframe')
      const viewport = width
      return {
        style:{}, remove() { state.removed++ },
        setAttribute(key:string, value:string) {
          assert.deepEqual([key, value], ['sandbox','allow-scripts allow-forms'])
        },
        contentWindow:{
          postMessage(data:unknown, target:string, [port]:[MessagePort]) {
            assert.equal(target, '*')
            assert.deepEqual(data, { type:'mount', verify:true, files, steps:scenario.steps,
              values:{}, contentGrant:false, contentAI:false })
            port.postMessage({ type:'ready', ...ok })
            port.postMessage({ type:'observation', retained:false, ...reply!(viewport) })
          },
        },
      }
    },
    body:{ append(frame:HTMLIFrameElement) {
      assert.match(frame.srcdoc, /connect-src 'none'/)
      assert.match(frame.srcdoc, /form-action 'none'/)
      assert.ok(!frame.srcdoc.includes(files.js))
      frame.onload!(new Event('load'))
    } },
  }
  Object.defineProperty(globalThis, 'document', { configurable:true, value:document })
  t.after(() => { Reflect.deleteProperty(globalThis, 'document') })
  t.mock.method(chromium, 'launch', async (options:Record<string, unknown>) => {
    assert.equal(options.chromiumSandbox, true)
    assert.deepEqual(options.env, {})
    return {
      close() { state.closed++; return Promise.resolve() },
      newContext(options:{ offline:boolean, serviceWorkers:string, viewport:{ width:number } }) {
        assert.equal(options.offline, true)
        assert.equal(options.serviceWorkers, 'block')
        return {
          route(pattern:RegExp, handle:Function) {
            assert.match('https://example.invalid/', pattern)
            assert.equal(handle({ abort:() => 'blocked' }), 'blocked')
          },
          routeWebSocket(pattern:RegExp, handle:Function) {
            assert.match('wss://example.invalid/', pattern)
            assert.equal(handle({ close:() => 'closed' }), 'closed')
          },
          newPage() {
            return { route(){}, goto(){}, evaluate(fn:(arg:unknown) => unknown, arg:unknown) {
              width = options.viewport.width
              return reply ? fn(arg) : new Promise(() => {})
            } }
          },
          close() { state.contexts++ },
        }
      },
    }
  })
  return state
}

test('offline channel isolates viewports and projects only observation fields', async t => {
  const state = fixture(t, width => width === 360 ? expected.mobile : ok)
  assert.deepEqual(await probeProduct(files, scenario, new AbortController().signal), expected)
  assert.deepEqual(state, { closed:1, contexts:2, removed:2 })
})

test('rejects invalid results and impossible completion steps', async t => {
  let output:object = { ...ok, wrote:'true' }
  const state = fixture(t, () => output)
  for (const value of [output, { ...ok, step:2 }]) {
    output = value
    await assert.rejects(probeProduct(files, scenario, new AbortController().signal), /Invalid sandbox observation/)
  }
  assert.equal(state.closed, 2)
})

test('renderer stalls time out on the host and close both contexts', async t => {
  t.mock.timers.enable({ apis:['setTimeout'] })
  const state = fixture(t, null)
  const run = probeProduct(files, null, new AbortController().signal)
  await new Promise<void>(resolve => setImmediate(resolve))
  t.mock.timers.tick(7500)
  const timeout = { result:'timeout', step:0, wrote:false, overflow:null }
  assert.deepEqual(await run, { desktop:timeout, mobile:timeout })
  assert.deepEqual(state, { closed:1, contexts:2, removed:0 })
})

test('abort during a stalled evaluation closes both contexts and the browser', async t => {
  const state = fixture(t, null)
  const controller = new AbortController()
  const run = probeProduct(files, scenario, controller.signal)
  await new Promise<void>(resolve => setImmediate(resolve))
  controller.abort()
  await assert.rejects(run, { name:'AbortError' })
  assert.deepEqual(state, { closed:1, contexts:2, removed:0 })
})

test('abort and invalid input prevent launch', async t => {
  const launch = t.mock.method(chromium, 'launch', () => assert.fail())
  await assert.rejects(probeProduct(files, null, AbortSignal.abort()), { name:'AbortError' })
  await assert.rejects(probeProduct(files, { ...scenario, steps:[] }, new AbortController().signal))
  assert.equal(launch.mock.callCount(), 0)
})

test('abort during launch closes a late browser without opening contexts', async t => {
  const pending = Promise.withResolvers<{ close():Promise<void> }>()
  let closed = false
  t.mock.method(chromium, 'launch', () => pending.promise)
  const controller = new AbortController()
  const run = probeProduct(files, scenario, controller.signal)
  controller.abort()
  await assert.rejects(run, { name:'AbortError' })
  pending.resolve({ async close() { closed = true } })
  await pending.promise
  assert.ok(closed)
})

test('stalled context creation fails and late contexts are disposed', async t => {
  t.mock.timers.enable({ apis:['setTimeout'] })
  const pending = Promise.withResolvers<{ close():Promise<void> }>()
  let contexts = 0
  let browsers = 0
  t.mock.method(chromium, 'launch', async () => ({
    newContext:() => pending.promise,
    async close() { browsers++ },
  }))
  const run = probeProduct(files, scenario, new AbortController().signal)
  await new Promise<void>(resolve => setImmediate(resolve))
  t.mock.timers.tick(7500)
  await assert.rejects(run, /deadline exceeded/)
  pending.resolve({ async close() { contexts++ } })
  await pending.promise
  assert.equal(contexts, 2)
  assert.equal(browsers, 1)
})

test('setup stalls and hung cleanup cannot hold the probe open', async t => {
  t.mock.timers.enable({ apis:['setTimeout'] })
  const stalled = () => new Promise(() => {})
  const close = t.mock.fn(stalled)
  t.mock.method(chromium, 'launch', async () => ({
    newContext:async () => ({ route:stalled, close }), close,
  }))
  const run = probeProduct(files, scenario, new AbortController().signal)
  const rejected = assert.rejects(run, /deadline exceeded/)
  for (const delay of [7500, 1000, 1000]) {
    await new Promise<void>(resolve => setImmediate(resolve))
    t.mock.timers.tick(delay)
  }
  await rejected
  assert.equal(close.mock.callCount(), 3)
})

// Only run in a disposable environment with system-level network isolation.
test('real sandbox submits a form with preventDefault and detects mobile overflow', async () => {
  assert.deepEqual(await probeProduct(files, scenario, new AbortController().signal), expected)
})
