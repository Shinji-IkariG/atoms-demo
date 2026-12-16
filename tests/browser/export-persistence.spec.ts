import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import type { Page } from '@playwright/test'
import { serve } from '../../server/http.ts'
import { provider } from '../../server/provider.ts'
import { isolated } from '../support/db.ts'
import { expect, previewPainted, test } from './session.ts'

const app = (page: Page) => page.frameLocator('iframe[title="应用预览"], iframe[title="应用"]')
const records = (page: Page) => app(page).locator('#records')

for (const title of ['社区维修站', '陶杯验收簿']) {
  async function write(page: Page, name: string) {
    await previewPainted(page)
    const frame = app(page)
    if (title === '社区维修站') {
      await frame.locator('#device').fill(name)
      await frame.locator('#fault').fill('无法启动')
      await frame.locator('#saveOrder').click()
    } else {
      await frame.locator('#draft').fill(name + '|295')
      await frame.locator('#verified').check()
      await frame.locator('#save').click()
    }
    await expect(records(page)).toContainText(name)
  }

  test(title + '导出后独立保存手写记录，刷新和重开均保留', async ({ page, browser, isMobile, hasTouch }, info) => {
    const db = await isolated()
    const close = await serve(db.store, provider('disabled'), '127.0.0.1', 0, false, { trials: true })
    try {
      await page.goto('http://127.0.0.1:' + close.port)
      await page.getByRole('button', { name: '试用已生成应用' }).click()
      await page.getByRole('dialog').getByRole('button', { name: new RegExp(title) }).click()
      await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
      const projectId = page.url().split('/').pop()!
      const original = '原件' + randomUUID().slice(0, 8)
      const local = '副本' + randomUUID().slice(0, 8)
      const saved = page.waitForResponse(r => r.url().endsWith('/data') && r.request().method() === 'PUT')
      await write(page, original)
      expect((await saved).status()).toBe(200)
      await page.reload()
      await expect(records(page)).toContainText(original)

      const pending = page.waitForEvent('download')
      await page.getByRole('button', { name: '下载应用' }).click()
      const file = info.outputPath('app.html')
      await (await pending).saveAs(file)
      const html = await readFile(file, 'utf8')
      expect(html.includes(original)).toBe(false)
      expect(html.includes(projectId)).toBe(false)

      const offline = await browser.newContext({ offline: true, viewport: page.viewportSize(), isMobile, hasTouch })
      const errors: string[] = []
      offline.on('request', req => {
        if (/^https?:/.test(req.url())) errors.push('网络请求')
      })
      offline.on('console', msg => {
        if (msg.type() === 'error') errors.push(msg.text())
      })
      offline.on('page', tab => {
        tab.on('pageerror', err => errors.push(err.message))
        tab.on('websocket', () => errors.push('WebSocket'))
      })
      try {
        const url = pathToFileURL(file).href
        const tab = await offline.newPage()
        await tab.goto(url)
        await expect(records(tab)).toBeAttached()
        await expect(records(tab)).not.toContainText(original)
        await write(tab, local)
        await tab.reload()
        await expect(records(tab)).toContainText(local)
        await tab.close()
        const reopened = await offline.newPage()
        await reopened.goto(url)
        await expect(records(reopened)).toContainText(local)
        await expect(records(reopened)).not.toContainText(original)
      } finally {
        await offline.close()
      }
      expect(errors).toEqual([])
      await page.reload()
      await expect(records(page)).toContainText(original)
      await expect(records(page)).not.toContainText(local)
    } finally {
      await page.close()
      await close()
      await db.drop(true)
    }
  })
}
