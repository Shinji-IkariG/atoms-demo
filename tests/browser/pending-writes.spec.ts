import { readFile } from 'node:fs/promises'
import { compose, expect, test } from './session.ts'

for (const discard of [false, true]) {
  test(discard ? '重试前放弃内存数据，刷新不恢复旧暂存' : '断网且暂存失败，可下载最新数据并重试保存', async ({ page }) => {
    await page.addInitScript(() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('draft:writes-') && document.body?.dataset.full) {
          throw new DOMException('full', 'QuotaExceededError')
        }
        set.call(this, key, value)
      }
    })
    await page.goto('/')
    await compose(page).fill('数据保存回归')
    await page.getByRole('button', { name:'开始构建' }).click()
    const frame = page.frameLocator('iframe[title="应用预览"]')
    await expect(frame.locator('h1')).toHaveText('测试页')
    async function save(value: string) {
      await frame.getByLabel('待保存').fill(value)
      await frame.getByRole('button', { name:'保存', exact:true }).click()
    }
    const path = '**/api/projects/*/data'
    await page.route(path, route => route.request().method() === 'PUT' ? route.abort('failed') : route.continue())
    const alert = page.locator('.save-error')
    if (discard) {
      await save('旧数据')
      await expect(alert).toContainText('仅在本标签页暂存')
    }
    await page.evaluate(() => { document.body.dataset.full = '1' })
    await save('最新数据')
    await expect(alert).toContainText('仅在内存中')
    await expect(alert).toContainText('请先下载')
    expect(await page.evaluate(() => Object.keys(sessionStorage).some(k => k.startsWith('draft:writes-')))).toBe(false)
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      alert.getByText('下载最新数据').click(),
    ])
    expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual({ answer:'最新数据' })
    if (discard) {
      page.once('dialog', dialog => dialog.accept())
      await alert.getByText('放弃并重载').click()
    } else {
      await page.unroute(path)
      await alert.getByRole('button', { name:'重试' }).click()
      await expect(page.getByText('数据已保存')).toBeVisible()
    }
    await expect(alert).toHaveCount(0)
    await page.reload()
    await expect(frame.locator('h1')).toHaveText('测试页')
    await expect(alert).toHaveCount(0)
    await expect(frame.locator('output')).toHaveText(discard ? '' : '最新数据')
  })
}
