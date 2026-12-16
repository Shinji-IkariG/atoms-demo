import { readFile } from 'node:fs/promises'
import { compose, expect, previewPainted, test } from './session.ts'

for (const lateSuccess of [false, true]) {
  const scenario = lateSuccess ? '首笔成功响应迟到，第二笔断线' : '首笔断线后继续保存第二笔'
  test(scenario + '，刷新可下载最新暂存并按确认进度重试', async ({ page }) => {
    await page.goto('/')
    await compose(page).fill('连续保存表单')
    await page.getByRole('button', { name:'开始构建' }).click()
    const frame = page.frameLocator('iframe[title="应用预览"]')
    await expect(frame.locator('h1')).toHaveText('测试页')
    await previewPainted(page)
    async function save(value: string) {
      await frame.getByLabel('待保存').fill(value)
      await frame.getByRole('button', { name:'保存', exact:true }).click()
      await expect(frame.locator('output')).toHaveText(value)
    }

    const writes: string[] = []
    const first = '初稿'
    const latest = '修订稿'
    const alert = page.getByRole('alert').filter({ hasText:'有未保存的应用数据' })
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/projects/*/data', async route => {
      const request = route.request()
      if (request.method() !== 'PUT') return route.continue()
      writes.push(request.postDataJSON().values.answer)
      if (lateSuccess && writes.length === 1) {
        const response = await route.fetch()
        expect(response.ok()).toBe(true)
        await gate
        return route.fulfill({ response })
      }
      if (writes.length === (lateSuccess ? 2 : 1)) return route.abort('failed')
      return route.continue()
    })

    try {
      await save(first)
      if (lateSuccess) await expect(page.getByText('保存应用数据…')).toBeVisible()
      else await expect(alert).toBeVisible()
      await save(latest)
      // Wait for the host to receive the second snapshot across the iframe boundary.
      await expect.poll(() => page.evaluate(() => {
        const key = Object.keys(sessionStorage).find(k => k.startsWith('draft:writes-'))
        return key && JSON.parse(sessionStorage.getItem(key)!).latest?.answer
      })).toBe(latest)
      expect(writes).toEqual([first])
    } finally {
      release()
    }
    await expect(alert).toContainText('仅在本标签页暂存')
    await expect(page.getByText('数据已保存')).toHaveCount(0)
    await page.reload()
    await expect(alert).toContainText('上次保存尚未确认')
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      alert.getByRole('button', { name:'下载暂存' }).click(),
    ])
    expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual({ answer:latest })
    await alert.getByRole('button', { name:'重试' }).click()
    await expect(page.getByText('数据已保存')).toBeVisible()
    expect(writes).toEqual(lateSuccess ? [first, latest, latest] : [first, first, latest])
    await page.reload()
    await expect(frame.locator('output')).toHaveText(latest)
    await expect(alert).toHaveCount(0)
  })
}
