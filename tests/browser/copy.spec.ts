import type { Page } from '@playwright/test'
import { test, expect, compose } from './session.ts'

const button = (p: Page, name:string) => p.getByRole('button', { name, exact:true })
const frame = (p: Page) => p.frameLocator('iframe[title="应用预览"]')
const content = (p: Page) => frame(p).locator('output')
const dataLabel = '复制当前已保存的应用数据'
async function save(p:Page, value:string) {
  // 子页 DOM 就绪时点击仍可能落在宿主 iframe 上。等遮罩消失并确认控件完整进入视口。
  const input = frame(p).getByLabel('待保存')
  await expect(p.locator('.frame-loading')).toBeHidden()
  await expect(input).toBeInViewport({ ratio:1 })
  await input.fill(value)
  const submit = frame(p).getByRole('button', { name:'保存' })
  await expect(submit).toBeInViewport({ ratio:1 })
  const done = p.waitForResponse(r => r.request().method() === 'PUT' && /\/projects\/[^/]+\/data$/.test(r.url()))
  if (await p.evaluate(() => navigator.maxTouchPoints > 0)) await submit.tap()
  else await submit.click()
  expect((await done).status()).toBe(200)
  await expect(content(p)).toHaveText(value)
  await expect(p.getByText('数据已保存')).toBeVisible()
}
async function begin(page: Page) {
  await page.goto('/')
  await compose(page).fill('副本测试')
  await button(page,'开始构建').click()
  await expect(frame(page).locator('h1')).toHaveText('测试页')
  await save(page,'原始记录')
}
async function copy(page:Page) {
  await button(page,'版本历史').click()
  await button(page,'从 v1 新建项目').click()
}
async function open(page:Page) {
  const popup = page.context().waitForEvent('page')
  await page.getByRole('link', { name:'打开副本' }).click()
  const tab = await popup
  await expect(frame(tab).locator('h1')).toHaveText('测试页')
  return tab
}

test('复制历史版只带选中代码，默认空数据，原版仍可修改', async ({page}) => {
  await begin(page)
  if (await page.locator('.mobile-modes').isVisible()) await button(page,'对话').click()
  await page.getByLabel('继续描述需求').fill('更新标题')
  await button(page, '发送').click()
  await expect(frame(page).locator('h1')).toHaveText('新版')
  await copy(page)
  await expect(page.getByLabel(dataLabel)).not.toBeChecked()
  await page.getByLabel('新项目名称').fill('单独修改')
  await button(page,'创建副本').click()
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('已创建「单独修改」')
  const child = await open(page)
  await expect(content(child)).toBeEmpty()
  await expect(button(child,'版本历史')).toContainText('v1')
  await save(child,'单独的内容')
  await child.reload()
  await expect(content(child)).toHaveText('单独的内容')
  await child.close()
  await page.getByTitle('关闭版本历史').click()
  await page.reload()
  await expect(frame(page).locator('h1')).toHaveText('新版')
  await expect(content(page)).toHaveText('原始记录')
  await expect(button(page,'版本历史')).toContainText('v2')
})

test('带数据复制响应丢失，重载后重试使用同一请求，两个版本的数据相互独立', async ({page}) => {
  await begin(page)
  const ids: string[] = []
  await page.route('**/versions/*/fork',async route => {
    ids.push(route.request().postDataJSON().id)
    if (ids.length === 1) {
      const res = await route.fetch()
      expect(res.status()).toBe(201)
      await route.abort()
    } else await route.continue()
  })
  await copy(page)
  await page.getByLabel(dataLabel).check()
  await button(page,'创建副本').click()
  await expect(page.getByRole('alert')).toContainText('重试会沿用同一个请求')
  await page.reload()
  await copy(page)
  await expect(page.getByLabel(dataLabel)).toBeChecked()
  await button(page,'重试创建').click()
  const child = await open(page)
  expect(ids).toHaveLength(2)
  expect(ids[0]).toBe(ids[1])
  await expect(content(child)).toHaveText('原始记录')
  await save(child,'副本记录')
  await child.close()
  await page.reload()
  await expect(content(page)).toHaveText('原始记录')
  expect((await (await page.request.get('/api/projects')).json()).projects).toHaveLength(2)
})

test('复制数据冲突时阻止旧快照创建后续项目', async ({page}) => {
  await begin(page)
  const loc = '/api' + new URL(page.url()).pathname
  const ws = await (await page.request.get(loc + '/workspace')).json()
  await copy(page)
  await page.getByLabel(dataLabel).check()
  const other = await page.request.put(loc + '/data', { data: { versionId:ws.active.id, revision:ws.data.revision, values:{answer:'其他保存'} },
    headers: { Origin:new URL(page.url()).origin } })
  expect(other.status()).toBe(200)
  await button(page,'创建副本').click()
  await expect(page.getByRole('alert')).toContainText('应用数据已更新')
  await page.reload()
  await expect(content(page)).toHaveText('其他保存')
  expect((await (await page.request.get('/api/projects')).json()).projects).toHaveLength(1)
})

async function holdCheck(page: Page) {
  const gate = Promise.withResolvers<void>()
  await page.route('**/versions/*/verification', async route => {
    await gate.promise
    await route.continue()
  })
  const request = page.waitForRequest('**/versions/*/verification')
  await page.goto('/')
  await compose(page).fill('断言失败')
  await button(page,'开始构建').click()
  await request
  await expect(page.locator('.check-notice')).toContainText('正在检查')
  return async () => {
    const response = page.waitForResponse('**/versions/*/verification')
    gate.resolve()
    expect((await response).status()).toBe(200)
  }
}

test('检查中收起提示后结果不回弹，检查页仍能查看提醒', async ({page}) => {
  const release = await holdCheck(page)
  const notice = page.locator('.check-notice')
  await button(page,'收起检查提示').click()
  await expect(notice).toBeHidden()
  const preview = frame(page).owner()
  await expect(preview).toBeVisible()
  const before = await preview.boundingBox()
  await release()
  const checks = button(page,'检查')
  await expect(checks.locator('.attention')).toBeVisible()
  await expect(notice).toBeHidden()
  expect(await preview.boundingBox()).toEqual(before)
  await checks.click()
  await expect(page.locator('.repair-row')).toContainText('实际结果与预期不符')
  await expect(button(page,'重新检查')).toBeEnabled()
})

test('自动检查出现提醒时预览和保存按钮保持原位', async ({page, hasTouch}) => {
  const release = await holdCheck(page)
  const notice = page.locator('.check-notice')
  const preview = frame(page).owner()
  const submit = frame(page).getByRole('button', { name:'保存' })
  const boxes = () => Promise.all([notice.boundingBox(), preview.boundingBox(), submit.boundingBox()])
  await expect(submit).toBeVisible()
  await expect(notice).toContainText('正在检查')
  const before = await boxes()
  const box = before[2]!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await expect(notice).toContainText('试试')
  await save(page,'检查中保存')
  const value = '原坐标保存'
  await frame(page).getByLabel('待保存').fill(value)
  await release()
  await expect(notice).toContainText('实际结果与预期不符')
  await expect(notice).not.toContainText('试试')
  expect(await boxes()).toEqual(before)
  const done = page.waitForResponse(r => r.request().method() === 'PUT' && /\/projects\/[^/]+\/data$/.test(r.url()))
  if (hasTouch) await page.touchscreen.tap(x,y)
  else await page.mouse.click(x,y)
  expect((await done).status()).toBe(200)
  await expect(content(page)).toHaveText(value)
  await page.reload()
  await expect(content(page)).toHaveText(value)
})
