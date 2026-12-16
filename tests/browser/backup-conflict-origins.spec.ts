import { readFile } from 'node:fs/promises'
import type { Page, Route } from '@playwright/test'
import { button, test } from './manual-session.ts'
import { expect, previewPainted } from './session.ts'

const app = (page:Page) => page.frameLocator('iframe[title="应用预览"], iframe[title="应用"]')

async function openList(page:Page, url:string) {
  await page.goto(url)
  await page.getByRole('button', { name:/^空白副本（\d+），试用已生成应用$/ }).click()
  await page.getByRole('dialog').getByRole('button',{ name:/发稿清单/ }).click()
  await expect(app(page).locator('#title')).toBeVisible()
  await previewPainted(page)
  return page.url()
}

async function add(page:Page, title:string, status = 200) {
  await app(page).locator('#title').fill(title)
  await app(page).locator('#date').fill('2028-04-05')
  const saved = page.waitForResponse(r => r.url().endsWith('/data') && r.request().method() === 'PUT')
  await app(page).locator('#save').click()
  expect((await saved).status()).toBe(status)
}

async function checkFile(page:Page, label:string, included:string, excluded:string) {
  const target = button(page,label)
  const file = await test.step(`下载：${label}（${included}）`, async () => {
    await expect(target).toBeVisible()
    await previewPainted(page)
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      touch ? target.tap() : target.click(),
    ])
    return download
  })
  const data = JSON.parse(await readFile(await file.path(),'utf8'))
  expect(data.postPlan).toContainEqual(expect.objectContaining({ title:included }))
  expect(JSON.stringify(data)).not.toContain(excluded)
}

test('发稿冲突后暂存只保留本页新增，数据面板和恢复窗口只导出已保存新增', async ({ page, context, manualURL, isMobile }) => {
  await openList(page,manualURL)
  await button(page,'代码').click()
  await button(page,'style.css').click()
  await page.getByLabel('源代码').press('Control+End')
  await page.keyboard.insertText('\nh1 { letter-spacing: 1px }')
  await button(page,'保存版本').click()
  await expect(button(page,'版本历史')).toContainText('v2')
  await button(page,'预览').click()
  await expect(app(page).locator('#title')).toBeVisible()
  await previewPainted(page)
  const [other] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link',{ name:'在新标签页打开当前应用' }).click(),
  ])
  const a = '独立页稿件A', b = '主页面稿件B'
  await other.bringToFront()
  await expect(app(other).locator('#title')).toBeVisible()
  await previewPainted(other)
  await add(other,a)
  await page.bringToFront()
  await expect(app(page).locator('#records')).not.toContainText(a)
  await add(page,b,409)
  await checkFile(page,'下载暂存',b,a)
  await button(page,'数据').click()
  await checkFile(page,'导出 JSON',a,b)
  await checkFile(page,'下载暂存',b,a)

  // 从独立页进入编辑器，主页面的冲突保持未处理。
  await other.bringToFront()
  await other.getByRole('link',{ name:'返回编辑' }).click()
  await button(other,'版本历史').click()
  const previous = other.locator('.history-entry').filter({ hasText:'版本 1' })
  if (isMobile) await previous.tap()
  else await previous.click()
  await button(other,'恢复此版').click()
  await expect(other.getByRole('dialog',{ name:'恢复版本' })).toBeVisible()
  await checkFile(other,'导出当前数据',a,b)
  await other.close()
})

test('慢导出期间反复点击只请求一次，切换项目后只下载当前清单', async ({ page, manualURL }) => {
  const first = '前一项目稿件', second = '后一项目稿件'
  const next = await openList(page,manualURL)
  await add(page,second)
  const current = await openList(page,manualURL)
  expect(current).not.toBe(next)
  await add(page,first)
  await button(page,'数据').click()

  const downloads:string[] = []
  page.on('download', file => downloads.push(file.suggestedFilename()))
  const endpoint = manualURL + '/api' + new URL(current).pathname + '/workspace'
  let requests = 0
  const pending = Promise.withResolvers<Route>()
  await page.route(endpoint, route => {
    requests++
    pending.resolve(route)
  })
  await button(page,'导出 JSON').click()
  const route = await pending.promise
  const response = await route.fetch()
  expect(response.ok()).toBe(true)
  const loading = button(page,'正在导出…')
  await expect(loading).toBeDisabled()
  await loading.click({ force:true, clickCount:3 })
  await page.goto(next)
  await expect(app(page).locator('#records')).toContainText(second)
  await button(page,'数据').click()
  await route.fulfill({ response })
  await checkFile(page,'导出 JSON',second,first)
  await checkFile(page,'导出 JSON',second,first)
  expect(requests).toBe(1)
  expect(downloads).toHaveLength(2)
})
