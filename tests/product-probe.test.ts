import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { chromium } from '@playwright/test'
import type { Scenario } from '../shared/checks.ts'
import { probeProduct } from '../scripts/product-probe.ts'

const files = {
  html:'<input id="draft"><button>排期</button><section></section>',
  css:'section { width:500px }',
  js:`document.querySelector('button').onclick = () => {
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
          assert.deepEqual([key, value], ['sandbox','allow-scripts'])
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
          route() {}, routeWebSocket() {},
          newPage() {
            return { evaluate(fn:(arg:unknown) => unknown, arg:unknown) {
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

test('abort and invalid input prevent launch', async t => {
  const launch = t.mock.method(chromium, 'launch', () => assert.fail())
  await assert.rejects(probeProduct(files, null, AbortSignal.abort()), { name:'AbortError' })
  await assert.rejects(probeProduct(files, { ...scenario, steps:[] }, new AbortController().signal))
  assert.equal(launch.mock.callCount(), 0)
})

test('real sandbox replays draft scheduling and detects mobile overflow', async t => {
  try {
    assert.deepEqual(await probeProduct(files, scenario, new AbortController().signal), expected)
  } catch (error) {
    if (error instanceof Error && error.message.includes('Chromium sandboxing failed')) {
      return t.skip('Chromium sandbox unavailable on this host')
    }
    throw error
  }
})
