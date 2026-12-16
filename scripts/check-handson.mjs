import { chromium, expect, request } from '@playwright/test'

const report = { ok: false, stage: 'port', blocked: 0, errors: 0, runs: [] }
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const options = { maxRedirects: 0, timeout: 6000 }

function requireCheck(ok) {
  if (!ok) throw new Error('check failed')
}

function localOrigin(args) {
  const [port] = args
  requireCheck(args.length === 1 && /^[1-9][0-9]{0,4}$/.test(port) && Number(port) <= 65535)
  return new URL('http://127.0.0.1:' + port).origin
}

async function health(response) {
  requireCheck(response.status() === 200)
  const data = await response.json()
  requireCheck(data.status === 'ok' && data.provider === 'disabled' &&
    data.generation === false && data.availability === 'disabled' && data.trials === true)
}

function allowed(origin, method, url) {
  if (method !== 'GET' || !url.startsWith(origin + '/')) return false
  const path = url.slice(origin.length)
  return ['/', '/sandbox', '/mark.svg', '/api/health', '/api/projects'].includes(path) ||
    /^\/assets\/[\w.-]+\.(js|css|woff2?|svg|png)$/.test(path) ||
    /^\/api\/projects\/examples\/(editorial|repair|cups)\/preview(\?day=\d{4}-\d{2}-\d{2})?$/.test(path)
}

async function guard(context, origin) {
  context.on('console', message => { if (message.type() === 'error') report.errors++ })
  context.on('weberror', () => report.errors++)
  context.on('requestfailed', () => report.errors++)
  await context.routeWebSocket(/.*/, socket => {
    report.blocked++
    return socket.close()
  })
  await context.route('**/*', async route => {
    const req = route.request()
    if (!allowed(origin, req.method(), req.url())) {
      report.blocked++
      return route.abort()
    }
    // A continued request could follow a redirect without another route callback.
    try {
      const response = await route.fetch(options)
      requireCheck(response.status() === 200)
      if (req.url() === origin + '/api/health') await health(response)
      await route.fulfill({ response })
    } catch {
      report.errors++
      await route.abort().catch(() => {})
    }
  })
}

const samples = [
  ['editorial', '品牌 GEO 工作台', async app => {
    await expect(app.locator('#studio-context')).toHaveValue('b1')
    await button(app, '提及观察').click()
    await expect(app.locator('.week-delta')).toHaveText('本周较上周 +50 个百分点')
  }],
  ['repair', '社区维修站', async app => {
    await expect(app.locator('body')).toContainText('西厅投影幕')
    await app.locator('#device').fill('台灯')
    await app.locator('#fault').fill('不亮')
    await button(app, '保存工单').click()
    await expect(app.locator('body')).toContainText('WX-0005')
  }],
  ['cups', '陶杯验收簿', async app => {
    const draft = app.locator('#draft')
    await expect(app.locator('#preview')).toContainText('不合格 1')
    await draft.fill((await draft.inputValue()).replace('306', '305'))
    await expect(app.locator('#preview')).toContainText('不合格 0')
  }],
]

async function emptyWorkspace(context, origin) {
  const response = await context.request.get(origin + '/api/projects', options)
  requireCheck(response.status() === 200)
  const { projects } = await response.json()
  requireCheck(Array.isArray(projects) && projects.length === 0)
}

async function exercise(browser, origin, width, height, [key, title, interact]) {
  const run = { width, height, key, stage: 'start' }
  report.runs.push(run)
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: width < 600, hasTouch: width < 600,
    serviceWorkers: 'block', acceptDownloads: false,
  })
  try {
    await guard(context, origin)
    await emptyWorkspace(context, origin)
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    await page.goto(origin)
    const draft = page.getByRole('textbox', { name: '描述你的想法' })
    await expect(draft).toHaveValue('')
    await draft.fill('验收')
    requireCheck(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    run.stage = 'preview'
    await button(page, '体验' + title).click()
    await expect(button(page, '保存为项目')).toBeEnabled()
    const app = page.frameLocator('iframe[title="体验应用"]')
    requireCheck(await app.locator('body').evaluate(() =>
      window.appAI?.available === false && document.documentElement.scrollWidth <= innerWidth))
    requireCheck(await page.locator('.live-trial').evaluate(el => el.scrollWidth <= el.clientWidth))
    run.stage = 'interaction'
    await interact(app)
    await expect(page.locator('.trial-loading[role="alert"]')).toHaveCount(0)
    run.stage = 'plan'
    await button(page, '需求与方案').click()
    const plan = page.locator('.trial-design')
    await expect(plan.locator('ol li').first()).toBeVisible()
    await plan.locator('summary').click()
    await expect(plan.locator('ul li').first()).toBeVisible()
    const prompt = await plan.locator('blockquote').innerText()
    requireCheck(prompt.trim().length > 0)
    run.stage = 'draft'
    await button(page, '追加到首页草稿').click()
    await expect(draft).toHaveValue('验收\n' + prompt)
    await page.reload()
    await expect(draft).toHaveValue('验收\n' + prompt)
    run.stage = 'projects'
    await emptyWorkspace(context, origin)
  } finally {
    await context.close()
  }
  requireCheck(!report.blocked && !report.errors)
  run.stage = 'passed'
}

async function main() {
  const origin = localOrigin(process.argv.slice(2))
  report.stage = 'health'
  const probe = await request.newContext()
  try {
    await health(await probe.get(origin + '/api/health', options))
  } finally {
    await probe.dispose()
  }
  report.stage = 'chromium'
  const browser = await chromium.launch({ args: ['--no-proxy-server'] })
  try {
    report.stage = 'trials'
    for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
      for (const sample of samples) await exercise(browser, origin, width, height, sample)
    }
  } finally {
    await browser.close()
  }
  report.stage = 'passed'
  report.ok = true
}

try {
  await main()
} catch {
  // Browser exceptions can include page text, request details and session data.
  process.exitCode = 1
}
console.log(JSON.stringify(report))
