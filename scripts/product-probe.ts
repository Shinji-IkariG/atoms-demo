import { readFileSync } from 'node:fs'
import { chromium, type Browser } from '@playwright/test'
import { sourceFiles, type SourceFiles } from '../shared/contracts.ts'
import { reportInput, scenario as scenarioSchema, type Observation, type Scenario } from '../shared/checks.ts'

const sandbox = readFileSync(new URL('../shared/sandbox.html', import.meta.url), 'utf8')
const observed = reportInput.options[0].shape.desktop

class ProbeTimeout extends Error {}

async function bounded<T>(work:Promise<T>, ms:number, signal?:AbortSignal):Promise<T> {
  let timer:NodeJS.Timeout | undefined
  let cancel:() => void = () => {}
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ProbeTimeout('Product probe deadline exceeded')), ms)
      cancel = () => reject(signal?.reason)
      signal?.addEventListener('abort', cancel, { once:true })
      if (signal?.aborted) cancel()
    })])
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

type Resource = { close():Promise<void> }
function close(resource:Resource) {
  return bounded(resource.close(), 1000)
}

// Playwright acquisition cannot be cancelled. Dispose even a late result.
async function acquire<T extends Resource>(pending:Promise<T>, ms:number, signal:AbortSignal) {
  try {
    return await bounded(pending, ms, signal)
  } catch (error) {
    void pending.then(close).catch(() => {})
    throw error
  }
}

async function replay(browser: Browser, viewport: { width:number, height:number },
  files: SourceFiles, steps: Scenario['steps'], signal: AbortSignal): Promise<Observation> {
  const started = performance.now()
  const context = await acquire(browser.newContext({
    viewport, offline:true, serviceWorkers:'block', acceptDownloads:false, permissions:[],
  }), 7500, signal)
  const lifetime = new AbortController()
  const active = AbortSignal.any([signal, lifetime.signal])
  let evaluating = false
  async function observe() {
    active.throwIfAborted()
    await context.route(/.*/, route => route.abort())
    active.throwIfAborted()
    await context.routeWebSocket(/.*/, socket => socket.close())
    active.throwIfAborted()
    const page = await context.newPage()
    active.throwIfAborted()
    // Give srcdoc a real, intercepted embedding origin. Chromium's blank initial
    // document can lose its SiteInstance during parallel isolated frame startup.
    const origin = 'http://127.0.0.1:11915/probe'
    await page.route(origin, route => route.fulfill({contentType:'text/html',body:'<!doctype html><html><body></body></html>'}))
    await page.goto(origin)
    active.throwIfAborted()
    evaluating = true
    return page.evaluate(({ sandbox, files, steps }) => new Promise<unknown>(resolve => {
      const frame = document.createElement('iframe')
      frame.setAttribute('sandbox', 'allow-scripts allow-forms')
      frame.referrerPolicy = 'no-referrer'
      frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
      const { port1, port2 } = new MessageChannel()
      let mounted = false
      function finish(value: unknown) {
        port1.close()
        port2.close()
        frame.remove()
        resolve(value)
      }
      port1.onmessage = ({ data }) => {
        if (data?.type !== 'observation') return
        const { result, overflow, step, wrote } = data
        finish({ result, overflow, step, wrote })
      }
      frame.onload = () => {
        if (mounted) return finish({ result:'navigation', overflow:null, step:0, wrote:false })
        mounted = true
        frame.contentWindow!.postMessage({
          type:'mount', files, values:{}, steps, verify:true, contentGrant:false, contentAI:false,
        }, '*', [port2])
      }
      frame.srcdoc = sandbox
      document.body.append(frame)
    }), { sandbox, files, steps })
  }
  try {
    const result = await bounded(observe(), Math.max(0, 7500 - (performance.now() - started)), signal)
    const parsed = observed.safeParse(result)
    if (!parsed.success || parsed.data.step > steps.length ||
      (parsed.data.result === 'ok' && (parsed.data.step !== steps.length || parsed.data.overflow === null))) {
      throw new Error('Invalid sandbox observation')
    }
    return parsed.data
  } catch (error) {
    signal.throwIfAborted()
    if (evaluating && error instanceof ProbeTimeout) return { result:'timeout', overflow:null, step:0, wrote:false }
    throw error
  } finally {
    lifetime.abort()
    await close(context)
  }
}

// Run in a disposable, network-isolated test process. Browser routing alone
// cannot enforce an OS-level egress policy for every Chromium subsystem.
export async function probeProduct(files: SourceFiles, scenario: Scenario | null, signal: AbortSignal):
Promise<{ desktop:Observation, mobile:Observation }> {
  signal.throwIfAborted()
  const source = sourceFiles.parse(files)
  const steps = scenarioSchema.nullable().parse(scenario)?.steps ?? []
  const browser = await acquire(chromium.launch({
    channel:process.env.BROWSER_CHANNEL === 'chromium' ? undefined : process.env.BROWSER_CHANNEL || 'chrome',
    chromiumSandbox:true, headless:true, env:{}, timeout:10000,
    args:['--disable-quic', '--dns-prefetch-disable', '--host-resolver-rules=MAP * ~NOTFOUND', '--disable-background-networking',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
  }), 10000, signal)
  const lifetime = new AbortController()
  const active = AbortSignal.any([signal, lifetime.signal])
  try {
    signal.throwIfAborted()
    const [desktop, mobile] = await Promise.all([
      replay(browser, { width:1024, height:720 }, source, steps, active),
      replay(browser, { width:360, height:780 }, source, steps, active),
    ])
    signal.throwIfAborted()
    return { desktop, mobile }
  } finally {
    lifetime.abort()
    await close(browser)
    signal.throwIfAborted()
  }
}
