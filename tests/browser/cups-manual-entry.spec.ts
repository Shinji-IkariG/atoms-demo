import { verifiedExamples } from '../../server/verified-examples.ts'
import { pathToFileURL } from 'node:url'
import type { FrameLocator } from '@playwright/test'
import { expect, previewPainted } from './session.ts'
import { button, preview, test } from './manual-session.ts'

async function manualEntry(app: FrameLocator) {
  await expect(app.locator('#review')).toHaveText('手工核对验收单')
  await expect(app.locator('#extract')).toBeHidden()
  await expect(app.locator('#instruction')).toBeHidden()
  await expect(app.locator('#draft')).toBeInViewport()
  expect(await app.locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test('陶杯手工首屏可核对三条草稿，保留四条记录，离线副本独立录入', async ({page, manualURL, isMobile, browser}, info) => {
  if (isMobile) await page.setViewportSize({width:320,height:568})
  await page.goto(manualURL)
  await button(page,'体验陶杯验收簿').click()
  await expect(button(page,'保存为项目')).toBeEnabled()
  await previewPainted(page)
  const app = page.frameLocator('iframe[title="体验应用"]')
  await manualEntry(app)
  await expect(app.locator('#total')).toHaveText('4')
  const draft = app.locator('#draft')
  await draft.fill((await draft.inputValue()).replace('306','305'))
  await expect(app.locator('#save')).toBeDisabled()
  await app.locator('#verified').check()
  await app.locator('#save').click()
  await expect(app.locator('#total')).toHaveText('7')
  await button(page,'保存为项目').click()
  await button(page,'创建并打开').click()
  const kept = preview(page)
  await expect(kept.locator('#total')).toHaveText('7')
  await previewPainted(page)
  await manualEntry(kept)
  await kept.locator('#jump').click()
  await expect(kept.locator('#search')).toBeFocused()
  await kept.locator('#search').fill('溪月')
  await expect(kept.locator('#records')).toContainText('305')

  const [download] = await Promise.all([page.waitForEvent('download'),button(page,'下载应用').click()])
  const file = info.outputPath('cups.html')
  await download.saveAs(file)
  const offline = await browser.newPage({offline:true, viewport:page.viewportSize(), isMobile, hasTouch:isMobile})
  try {
    await offline.goto(pathToFileURL(file).href)
    const local = offline.frameLocator('iframe')
    await manualEntry(local)
    await expect(local.locator('#total')).toHaveText('0')
    await local.locator('#draft').fill('A01|295')
    await local.locator('#verified').check()
    await local.locator('#save').click()
    await expect.poll(() => offline.evaluate(() => localStorage.getItem(localStorage.key(0) || ''))).toContain('A01')
    await offline.reload()
    await expect(local.locator('#records')).toContainText('A01')
  } finally {
    await offline.close()
  }
})

test('沙箱权限恢复后原文和手工草稿仍可用', async ({page, manualURL}) => {
  await page.goto(manualURL)
  await page.evaluate(files => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts','allow-forms')
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;background:white;z-index:99999'
    const {port1,port2} = new MessageChannel()
    Reflect.set(window,'cupsPort',port1)
    frame.onload = () => frame.contentWindow!.postMessage({
      type:'mount', files, values:{}, contentGrant:true, contentAI:true,
    },'*',[port2])
    frame.src = '/sandbox'
    document.body.append(frame)
  }, verifiedExamples.cups.result.files)
  const app = page.frameLocator('iframe[src="/sandbox"]')
  const access = (enabled:boolean) => page.evaluate(enabled =>
    Reflect.get(window,'cupsPort').postMessage({type:'content-access',enabled}), enabled)
  await expect(app.locator('#extract')).toBeEnabled()
  await expect(app.locator('#extract')).toBeVisible()
  await app.locator('#source').fill('A01 量得 299 毫升')
  await access(false)
  await expect(app.locator('#extract')).toBeHidden()
  await app.locator('#draft').fill('A01|299')
  await access(true)
  await expect(app.locator('#extract')).toBeVisible()
  await expect(app.locator('#extract')).toBeEnabled()
  await expect(app.locator('#source')).toHaveValue('A01 量得 299 毫升')
  await expect(app.locator('#draft')).toHaveValue('A01|299')
})
