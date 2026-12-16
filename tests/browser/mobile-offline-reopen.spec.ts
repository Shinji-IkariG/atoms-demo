import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import type { FrameLocator } from '@playwright/test'
import { button, preview, test } from './manual-session.ts'
import { expect, previewPainted } from './session.ts'

async function addBrand(app: FrameLocator, name: string) {
  await app.locator('#start-brand').tap()
  await app.locator('#brand-name').fill(name)
  await app.locator('#brand-save').tap()
  await expect(app.locator('#active-brand-name')).toHaveText(name)
}

test('小屏首次保存工作台后分别交付完整 JSON 和独立离线应用', async ({ page, browser, manualURL, isMobile }, info) => {
  test.skip(!isMobile, '仅验证手机触控流程')
  const viewport = { width: 320, height: 568 }
  await page.setViewportSize(viewport)
  await page.goto(manualURL + '/projects')
  await expect(page.getByText('还没有项目', { exact: true })).toBeVisible()
  await page.goto(manualURL)
  await expect(page.locator('.connection-warning')).toContainText('AI 生成未启用')
  await button(page, '体验品牌 GEO 工作台').tap()
  await button(page, '保存为项目').tap()
  await button(page, '创建并打开').tap()
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
  const app = preview(page)
  const options = app.locator('#studio-context option')
  await expect(options).toHaveCount(2)
  await previewPainted(page)
  const samples = await options.allTextContents()
  const names = ['云朵茶社🍵', '海边画室🎨']
  for (const name of names) {
    const saved = page.waitForResponse(r => r.url().endsWith('/data') && r.request().method() === 'PUT')
    await addBrand(app, name)
    expect((await saved).status()).toBe(200)
  }

  async function download(label: string, extension: string) {
    const pending = page.waitForEvent('download')
    await button(page, label).tap()
    const file = await pending
    expect(file.suggestedFilename().endsWith('.' + extension)).toBe(true)
    const path = info.outputPath('workspace.' + extension)
    await file.saveAs(path)
    return path
  }
  await button(page, '数据').tap()
  const json = await readFile(await download('导出 JSON', 'json'), 'utf8')
  const { brands, active } = JSON.parse(json).editorialWorkspace1
  expect(brands.map((b: { name: string }) => b.name)).toEqual([...samples, ...names])
  expect(active).toBe(brands[3].id)
  await button(page, '预览').tap()
  const file = await download('下载应用', 'html')
  const html = await readFile(file, 'utf8')
  for (const brand of brands.slice(2)) {
    expect(html.includes(brand.name)).toBe(false)
    expect(html.includes(brand.id)).toBe(false)
  }

  const offline = await browser.newContext({ viewport, isMobile, hasTouch: true, offline: true })
  const errors: string[] = []
  offline.on('request', req => {
    if (/^https?:/.test(req.url())) errors.push('网络请求')
  })
  offline.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  offline.on('page', tab => {
    tab.on('websocket', () => errors.push('WebSocket'))
    tab.on('pageerror', error => errors.push(error.message))
  })
  try {
    const tab = await offline.newPage()
    await tab.goto(pathToFileURL(file).href)
    const local = tab.frameLocator('iframe[title="应用"]')
    await expect(local.locator('#studio-context')).toBeDisabled()
    await previewPainted(tab)
    const name = '离线花坊🌷'
    await addBrand(local, name)
    await tab.reload()
    await expect(local.locator('#studio-context option')).toHaveText([name])
    await expect(local.locator('#active-brand-name')).toHaveText(name)
  } finally {
    await offline.close()
  }
  expect(errors).toEqual([])
  await page.reload()
  await expect(options).toHaveText([...samples, ...names])
})
