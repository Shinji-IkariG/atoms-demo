import { randomUUID } from 'node:crypto'
import type { Version, Workspace } from '../../shared/contracts.ts'
import { compose, expect, test } from './session.ts'

test('切换对比目标后忽略迟到的成功回执，按当前版字段核对', async ({ page }) => {
  test.setTimeout(45000)
  await page.goto('/')
  await compose(page).fill('静态测试')
  const verified = page.waitForResponse('**/versions/*/verification')
  await page.getByRole('button', { name:'开始构建' }).click()
  await verified
  const root = '/api' + new URL(page.url()).pathname
  const workspace:Workspace = await (await page.request.get(root + '/workspace')).json()
  const base = workspace.active!
  expect(base.verification).toBeTruthy()

  function variant(number:number, ai = false):Version {
    const input = '#field' + number
    const target = '#result' + number
    return {
      ...base, id:randomUUID(), number, contentAI:ai,
      scenario:{ name:'保存', reopen:{ input, target }, steps:[
        { action:'fill', selector:input, value:'占位' },
        { action:'click', selector:'button', value:'' },
        { action:'contains', selector:target, value:'占位' },
      ] },
      files:{
        html:`<input id="field${number}"><button>保存</button><output id="result${number}"></output><aside></aside>`,
        css:'',
        js:`const output = document.querySelector("output")
          document.querySelector("${number === 4 ? 'aside' : 'output'}").textContent = appStore.get("sample","")
          document.querySelector("button").onclick = async () => {
            const value = document.querySelector("input").value
            if (appStore.get("hostOnly",false) || !/^T[0-9a-f]{6}$/.test(value)) return
            output.textContent = value
            ${ai ? 'try { await appAI.generate({instruction:"摘要",input:value}) } catch { return }' : ''}
            appStore.set("sample",value)
          }`,
      },
    }
  }
  const old = variant(1)
  const restricted = variant(2, true)
  const current = variant(3)
  let active = current
  await page.route('**/projects/*/workspace', route => route.fulfill({ json:{
    ...workspace, data:{ ...workspace.data, values:{ hostOnly:true } }, active, versions:[active, restricted, old],
  } }))
  for (const version of [old, restricted]) {
    await page.route('**/versions/' + version.id, route => route.fulfill({ json:version }))
  }
  const unexpected:string[] = []
  await page.route('**/api/**', route => {
    const request = route.request()
    if (request.method() === 'GET' && !request.url().endsWith('/data')) return route.fallback()
    unexpected.push(request.method())
    return route.fulfill({ json:{} })
  })
  await page.reload()
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  const filter = page.getByRole('searchbox', { name:'查找版本' })
  const panel = page.locator('.cross-version')
  const status = panel.getByRole('status')
  async function compare(source:number) {
    await filter.fill(String(source))
    await button('与当前版对比').click()
    await expect(panel).toContainText(`v${source} → 当前 v${active.number}`)
    await expect(panel).toContainText('显示目标已变化')
    await expect(status).toBeEmpty()
    await button('检查旧版数据沿用').click()
  }
  await button('版本历史').click()
  // Hold the real readback at the host boundary. Keep the callback so it can
  // still run after the browser closes the port during unmount.
  await page.evaluate(() => {
    window.MessageChannel = class extends MessageChannel {
      constructor() {
        super()
        this.port1.addEventListener('message', event => {
          if (event.data?.type !== 'observation') return
          const keys = Object.keys(event.data).sort()
          if (keys.join() !== 'matched,overflow,result,retained,step,type,wrote') {
            throw new Error('检查回执包含意外字段')
          }
          if (event.data.result !== 'ok' || !event.data.retained || !event.data.matched) return
          const receive = this.port1.onmessage!
          event.stopImmediatePropagation()
          Reflect.set(window, 'deliverLate', () => receive.call(this.port1, event))
        })
      }
    }
  })
  await compare(1)
  await page.waitForFunction(() => Reflect.has(window, 'deliverLate'), undefined, { timeout:8000 })
  await expect(status).toHaveText('正在检查样本…')
  await filter.fill('2')
  await expect(page.locator('iframe[inert]')).toHaveCount(0)
  await compare(2)
  await expect(status).toContainText('未确认旧版写入样本', { timeout:9000 })
  await page.evaluate(() => Reflect.get(window, 'deliverLate')())
  await expect(status).toContainText('未确认旧版写入样本')
  await expect(status).not.toContainText('当前版已读取并保留样本')
  await filter.fill('1')
  await button('与当前版对比').click()
  await expect(status).toBeEmpty()
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)

  // Reload removes the interception and exercises the same pair to completion.
  await page.reload()
  await button('版本历史').click()
  await compare(1)
  await expect(status).toContainText('当前版已读取并保留样本，页面上也能看到它', { timeout:12000 })
  active = variant(4)
  await page.reload()
  await button('版本历史').click()
  await compare(1)
  await expect(status).toContainText('但未在检查位置看到它', { timeout:12000 })
  await expect(page.locator('iframe[inert]')).toHaveCount(0)
  expect(unexpected).toEqual([])
})
