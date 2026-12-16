import { randomUUID } from 'node:crypto'
import { compose, expect, test } from './session.ts'

for (const [name, read, expected] of [
  ['沿用旧键', 'appStore.get("answer","")', '当前版已读取并保留样本'],
  ['只读新键', 'appStore.get("newKey","")', '未观察到当前版读取样本'],
  ['别名迁移', 'appStore.get("newKey",appStore.get("answer",""))', '当前版已读取并保留样本'],
  ['无场景', '""', '旧版没有适用'],
  ['主动取消', '""', ''],
] as const) test('旧版数据沿用 · ' + name, async ({ page }) => {
  test.setTimeout(30000)
  const errors:string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  const button = (label:string) => page.getByRole('button', { name:label, exact:true })
  await page.goto('/')
  await compose(page).fill(name === '无场景' ? '静态测试' : '重开测试')
  const first = page.waitForResponse('**/versions/*/verification')
  await button('开始构建').click()
  await first
  const root = '/api' + new URL(page.url()).pathname
  const { active } = await (await page.request.get(root + '/workspace')).json()
  const migrate = name === '别名迁移' ? 'if(value)appStore.set("newKey",value)' : ''
  const edit = await page.request.post(root + '/edits', { data:{
    id:randomUUID(), baseId:active.id, files:{ html:'<h1>新版</h1><output></output>', css:'',
      js:'const value=' + read + ';document.querySelector("output").textContent=value;' + migrate },
  } })
  expect(edit.ok()).toBeTruthy()
  const second = page.waitForResponse('**/versions/*/verification')
  await page.reload()
  await second
  await button('版本历史').click()
  await button('与当前版对比').click()
  const panel = page.locator('.cross-version')
  await expect(panel).toBeVisible()
  const requests:string[] = []
  page.on('request', req => {
    if (req.method() !== 'GET' || req.url().endsWith('/data')) requests.push(req.method())
  })
  const run = button('检查旧版数据沿用')
  if (name === '无场景') {
    await expect(run).toHaveCount(0)
  } else if (name === '主动取消') {
    await page.route('**/sandbox', async route => {
      await new Promise(resolve => setTimeout(resolve, 900))
      await route.continue()
    })
    const probes = page.locator('iframe[inert]')
    for (const cancel of ['取消检查','收起对比']) {
      await run.click()
      await expect(probes).toHaveCount(1)
      await button(cancel).click()
      await expect(probes).toHaveCount(0)
    }
    await button('与当前版对比').click()
    await expect(run).toBeVisible()
    await expect(panel.getByRole('status')).toBeEmpty()
  } else {
    await run.click()
  }
  if (expected) await expect(panel).toContainText(expected, { timeout:12000 })
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(requests).toEqual([])
  expect(errors).toEqual([])
})
