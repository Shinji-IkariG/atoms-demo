import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { button, test } from './manual-session.ts'
import { expect } from './session.ts'

test('离线陶杯写入超限时不承诺已保存，备份可取回未落盘记录', async ({ page, manualURL, browser, isMobile }, info) => {
  await page.goto(manualURL)
  await button(page,'体验陶杯验收簿').click()
  await button(page,'保存为项目').click()
  await button(page,'创建并打开').click()
  const download = page.waitForEvent('download')
  await button(page,'下载应用').click()
  const file = info.outputPath('cups.html')
  await (await download).saveAs(file)

  const offline = await browser.newContext({
    offline:true, serviceWorkers:'block', viewport:page.viewportSize(), isMobile, hasTouch:isMobile,
  })
  const errors:string[] = []
  offline.on('request', request => {
    if (/^https?:/.test(request.url())) errors.push(request.url())
  })
  offline.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  offline.on('weberror', event => errors.push(event.error().message))
  await offline.routeWebSocket(/.*/, socket => {
    errors.push(socket.url())
    return socket.close()
  })
  try {
    const host = await offline.newPage()
    await host.goto(pathToFileURL(file).href)
    const app = host.frameLocator('iframe')
    await expect(app.locator('#total')).toHaveText('0')
    await app.locator('#draft').fill('A01|295')
    await app.locator('#verified').check()
    await host.evaluate(() => {
      Storage.prototype.setItem = () => { throw new DOMException('quota', 'QuotaExceededError') }
    })
    await app.locator('#save').click()
    await expect(host.locator('output')).toHaveText('此浏览器无法保存本地数据')
    await expect(host.locator('footer span')).toBeEmpty()
    await expect(app.locator('#records')).toContainText('A01')
    expect.soft(await app.locator('body').innerText()).not.toContain('已确认保存')

    const backup = button(host,'下载 JSON 备份')
    await expect(backup).toBeInViewport()
    const pending = host.waitForEvent('download')
    await backup.click()
    const json = JSON.parse(await readFile(await (await pending).path(), 'utf8'))
    expect(json.cups).toEqual([expect.objectContaining({ id:'A01', ml:295 })])
    await expect(backup).toBeVisible()
    expect(await host.evaluate(() => localStorage.length)).toBe(0)
    await host.reload()
    await expect(app.locator('#total')).toHaveText('0')
    await expect(app.locator('#records')).not.toContainText('A01')
    expect(errors).toEqual([])
  } finally {
    await offline.close()
  }
})
