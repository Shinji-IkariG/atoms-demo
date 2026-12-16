import { readFileSync } from 'node:fs'
import { chromium, type Browser } from '@playwright/test'
import { sourceFiles, type SourceFiles } from '../shared/contracts.ts'
import { reportInput, scenario as scenarioSchema, type Observation, type Scenario } from '../shared/checks.ts'

const sandbox = readFileSync(new URL('../shared/sandbox.html', import.meta.url), 'utf8')
const observed = reportInput.options[0].shape.desktop

async function replay(browser: Browser, viewport: { width:number, height:number },
  files: SourceFiles, steps: Scenario['steps'], signal: AbortSignal): Promise<Observation> {
  const context = await browser.newContext({
    viewport, offline:true, serviceWorkers:'block', acceptDownloads:false, permissions:[],
  })
  try {
    signal.throwIfAborted()
    await context.route('**/*', route => route.abort())
    await context.routeWebSocket('**/*', socket => socket.close())
    const page = await context.newPage()
    // Keep the deadline outside the renderer, including for a blocked event loop.
    let timer: NodeJS.Timeout | undefined
    try {
      const result = await Promise.race([
        page.evaluate(({ sandbox, files, steps }) => new Promise<unknown>(resolve => {
          const frame = document.createElement('iframe')
          frame.setAttribute('sandbox', 'allow-scripts')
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
        }), { sandbox, files, steps }),
        new Promise<Observation>(resolve => {
          timer = setTimeout(() => resolve({ result:'timeout', overflow:null, step:0, wrote:false }), 7500)
        }),
      ])
      const parsed = observed.safeParse(result)
      if (!parsed.success || parsed.data.step > steps.length ||
        (parsed.data.result === 'ok' && (parsed.data.step !== steps.length || parsed.data.overflow === null))) {
        throw new Error('Invalid sandbox observation')
      }
      return parsed.data
    } finally {
      clearTimeout(timer)
    }
  } finally {
    await context.close()
  }
}

// Run in a disposable, network-isolated test process. Browser routing alone
// cannot enforce an OS-level egress policy for every Chromium subsystem.
export async function probeProduct(files: SourceFiles, scenario: Scenario | null, signal: AbortSignal):
Promise<{ desktop:Observation, mobile:Observation }> {
  signal.throwIfAborted()
  const source = sourceFiles.parse(files)
  const steps = scenarioSchema.nullable().parse(scenario)?.steps ?? []
  const browser = await chromium.launch({
    chromiumSandbox:true, headless:true, env:{}, timeout:10000,
    args:['--host-resolver-rules=MAP * ~NOTFOUND', '--disable-background-networking',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
  })
  const cancel = () => { void browser.close().catch(() => {}) }
  signal.addEventListener('abort', cancel, { once:true })
  try {
    signal.throwIfAborted()
    const [desktop, mobile] = await Promise.all([
      replay(browser, { width:1024, height:720 }, source, steps, signal),
      replay(browser, { width:360, height:780 }, source, steps, signal),
    ])
    signal.throwIfAborted()
    return { desktop, mobile }
  } catch (error) {
    signal.throwIfAborted()
    throw error
  } finally {
    signal.removeEventListener('abort', cancel)
    await browser.close()
  }
}
