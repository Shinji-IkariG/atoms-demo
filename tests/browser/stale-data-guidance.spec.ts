import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { compose, expect, test } from './session.ts'

const frame = (page: Page) => page.frameLocator('iframe[title="应用预览"], iframe[title="应用"]')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact:true })

async function save(page: Page, value: string) {
  await frame(page).getByLabel('待保存').fill(value)
  await frame(page).getByRole('button', { name:'保存', exact:true }).click()
}

test('旧版写入冲突在手动重试和刷新后仍提示下载，确认放弃才载入已保存数据', async ({ page, context, isMobile }) => {
  await page.goto('/')
  await compose(page).fill('保存测试')
  await button(page, '开始构建').click()
  await expect(frame(page).locator('h1')).toHaveText('测试页')
  const [old] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name:'在新标签页打开当前应用' }).click(),
  ])
  await expect(frame(old).locator('h1')).toHaveText('测试页')
  await page.bringToFront()
  if (isMobile) await button(page, '对话').click()
  await page.getByLabel('继续描述需求').fill('继续修改')
  await button(page, '发送').click()
  await expect(frame(page).locator('h1')).toHaveText('新版')
  await save(page, '新版记录')
  await expect(page.getByText('数据已保存')).toBeVisible()

  await old.bringToFront()
  const writes: number[] = []
  old.on('response', response => {
    if (response.request().method() === 'PUT' && response.url().endsWith('/data')) writes.push(response.status())
  })
  await save(old, '本地记录')
  const alert = old.getByRole('alert')
  await expect(alert).toContainText('旧版更改无法直接写入')
  await button(old, '仍要重试').click()
  await expect.poll(() => writes).toEqual([409, 409])
  await expect(alert).toContainText('旧版更改无法直接写入')
  await old.reload()
  await expect(alert).toContainText('重载服务器已保存的数据')
  await expect(alert).not.toContainText('请重试')
  expect(await old.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  old.once('dialog', dialog => dialog.dismiss())
  await button(old, '放弃并重载').click()
  const [backup] = await Promise.all([old.waitForEvent('download'), button(old, '下载暂存').click()])
  expect(JSON.parse(await readFile(await backup.path(), 'utf8'))).toEqual({ answer:'本地记录' })
  old.once('dialog', dialog => dialog.accept())
  await button(old, '放弃并重载').click()
  await expect(frame(old).locator('output')).toHaveText('新版记录')
  expect(writes).toEqual([409, 409])
})
