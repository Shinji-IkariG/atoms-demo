import { readFile } from 'node:fs/promises'
import { compose, expect, test } from './session.ts'

for (const memoryOnly of [false, true]) {
  const label = memoryOnly ? '下载最新数据' : '下载暂存'
  test(label + '连续失败后可重试，保留本地记录和已保存数据', async ({ page, context }) => {
    await page.goto('/')
    await compose(page).fill('数据保存回归')
    await page.getByRole('button', { name:'开始构建' }).click()
    const preview = 'iframe[title="应用预览"]'
    const frame = page.frameLocator(preview)
    async function save(value: string) {
      await frame.getByLabel('待保存').fill(value)
      await frame.getByRole('button', { name:'保存', exact:true }).click()
    }
    await save('已保存')
    await expect(page.getByText('数据已保存')).toBeVisible()
    if (memoryOnly) await page.evaluate(() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('draft:writes-')) throw new DOMException('full', 'QuotaExceededError')
        set.call(this, key, value)
      }
    })
    const path = '**/api/projects/*/data'
    await page.route(path, route => route.request().method() === 'PUT' ? route.abort('failed') : route.continue())
    await save('本地修改')
    const alert = page.locator('.save-error')
    const button = alert.getByRole('button', { name:label })
    await expect(button).toBeVisible()
    await page.unroute(path)
    const drafts = () => page.evaluate(() => Object.keys(sessionStorage)
      .filter(key => key.startsWith('draft:writes-')).map(key => sessionStorage.getItem(key)))
    const before = await drafts()
    expect(before.length).toBe(memoryOnly ? 0 : 1)
    await page.evaluate(() => {
      const create = URL.createObjectURL
      let failures = 3
      URL.createObjectURL = blob => {
        if (failures-- > 0) throw new Error('Download unavailable')
        return create(blob)
      }
    })
    const error = alert.getByText(/下载失败/)
    for (let i = 0; i < 3; i++) {
      await button.click()
      await expect(error).toBeVisible()
      await expect(button).toBeEnabled()
      expect(await drafts()).toEqual(before)
    }
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
    expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual({ answer:'本地修改' })
    await expect(error).toHaveCount(0)
    await expect(button).toBeVisible()
    expect(await drafts()).toEqual(before)
    const fresh = await context.newPage()
    await fresh.goto(page.url())
    await expect(fresh.frameLocator(preview).locator('output')).toHaveText('已保存')
  })
}
