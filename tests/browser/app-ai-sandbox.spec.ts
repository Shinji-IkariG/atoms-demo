import { expect, test, type Page } from '@playwright/test'
import { previewPainted } from './session.ts'

declare global {
  interface Window {
    mockPort: MessagePort
    requests: unknown[]
  }
}

async function mount(page: Page, flags: Record<string, boolean | undefined>) {
  await page.goto('/')
  await page.evaluate(flags => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts','allow-forms')
    frame.style.cssText = 'position:fixed;inset:0;z-index:999999;background:white'
    const {port1, port2} = new MessageChannel()
    window.mockPort = port1
    window.requests = []
    port1.onmessage = e => window.requests.push(e.data)
    const files = {
      html: '<form><input><button>提交</button></form><button id="direct">直接</button><button id="later">延迟</button><output></output><div></div>',
      css: '',
      js: `
        const output = document.querySelector('output')
        const input = document.querySelector('input')
        async function run() {
          try { output.textContent = await appAI.generate({instruction:' 写 ', input:input.value || ' 原文 '}) }
          catch (e) { output.textContent = e.message }
        }
        document.querySelector('div').textContent = String(appAI.available)
        document.querySelector('form').onsubmit = run
        document.querySelector('#direct').onclick = run
        document.querySelector('#later').onclick = () => setTimeout(async () => {
          await run()
          output.dataset.delayed = 'finished'
        }, 20)
        run()
        setTimeout(() => document.querySelector('button').click(), 10)
      `,
    }
    frame.onload = () => frame.contentWindow!.postMessage({type:'mount',files,values:{},...flags}, '*', [port2])
    frame.src = '/sandbox'
    document.body.append(frame)
  }, flags)
  const app = page.frameLocator('iframe[src="/sandbox"]')
  await expect(app.locator('output')).not.toBeEmpty()
  await previewPainted(page)
  // A mocked clock can advance both animation frames before Chromium paints
  // the cross-origin surface. Wait for real hit-testing without clicking.
  const target = app.locator('#direct')
  await expect.poll(async () => {
    await target.hover()
    return target.evaluate(el => el.matches(':hover'))
  }).toBe(true)
  return app
}
const send = (page: Page, data: unknown) => page.evaluate(data => window.mockPort.postMessage(data), data)
const requests = (page: Page) => page.evaluate(() => window.requests.filter((r:any) => r.type === 'content-request'))

test('应用内生成仅接受当前端口的单次响应，支持点击和回车', async ({page}) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()) })
  const app = await mount(page, {contentAI:true})
  await expect(app.locator('div')).toHaveText('true')
  const button = app.locator('form button')
  const output = app.locator('output')
  await button.evaluate(el => (el as HTMLElement).click())
  expect(await requests(page)).toEqual([])
  await button.click()
  await expect.poll(() => requests(page)).toEqual([{type:'content-request',token:'1',instruction:' 写 ',input:' 原文 '}])
  const result = {type:'content-result', token:'1', text:'结果'}
  await send(page, {...result, error:'错误'})
  await send(page, {...result, token:'2'})
  await send(page, {...result, text:'\u202e'})
  await button.evaluate((_, data) => window.postMessage(data, '*'), result)
  await button.click()
  await expect(output).toContainText('等待')
  await send(page, result)
  await expect(output).toHaveText('结果')
  await app.locator('input').press('Enter')
  await expect.poll(() => requests(page)).toHaveLength(2)
  await send(page, {type:'content-result',token:'2',error:'已取消'})
  await expect(output).toHaveText('已取消')
  await button.click()
  await expect.poll(() => requests(page)).toHaveLength(3)
  await send(page, {type:'content-access', enabled:false})
  await send(page, {...result,token:'3'})
  await expect(output).toContainText('手动')
  await button.click()
  expect(await requests(page)).toHaveLength(3)
  await send(page, {type:'content-access', enabled:true})
  await app.locator('input').fill('x'.repeat(4001))
  await button.click()
  await expect(output).toContainText('长度')
  await app.locator('input').fill('新')
  await button.click()
  await expect.poll(() => requests(page)).toHaveLength(4)
  await send(page, {type:'inspect',active:true})
  await expect(output).toContainText('手动')
  expect(errors).toEqual([])
})

test('缺少授权和自动检查副本无法开启生成', async ({page}) => {
  for (const flags of [{}, {contentAI:false}, {contentAI:true,contentGrant:false}, {contentAI:true,contentGrant:true,verify:true}, {contentAI:true,contentGrant:true,historical:true}]) {
    const app = await mount(page, flags)
    await expect(app.locator('div')).toHaveText('false')
    await send(page, {type:'content-access', enabled:true})
    await app.locator('form button').click()
    await expect(app.locator('output')).toContainText('手动')
    expect(await requests(page)).toEqual([])
  }
})

test('直接点按可以申请，延迟调用被拒绝，等宿主超时后释放并忽略迟到响应', async ({page}) => {
  await page.clock.install()
  const app = await mount(page, {contentAI:true})
  const button = app.locator('#direct')
  const output = app.locator('output')
  await app.locator('#later').click()
  await page.clock.fastForward(100)
  await expect(output).toHaveAttribute('data-delayed', 'finished')
  await expect(output).toContainText('请点击或按回车提交')
  expect(await requests(page)).toEqual([])
  await button.click()
  await expect.poll(() => requests(page)).toHaveLength(1)
  await page.clock.fastForward(75001)
  await button.click()
  await expect(output).toContainText('等待')
  expect(await requests(page)).toHaveLength(1)
  await send(page, {type:'content-result', token:'1', error:'生成超时'})
  await expect(output).toContainText('超时')
  await button.click()
  await expect.poll(() => requests(page)).toHaveLength(2)
  await send(page, {type:'content-result', token:'1', text:'旧'})
  await send(page, {type:'content-result', token:'2', text:'新'})
  await expect(output).toHaveText('新')
})
