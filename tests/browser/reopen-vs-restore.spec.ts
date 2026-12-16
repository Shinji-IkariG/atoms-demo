import { readFile } from 'node:fs/promises'
import { compose, expect, previewPainted, test } from './session.ts'

test('恢复失败保留草稿，重试恢复后显示另一页在备份后保存的数据', async ({ page, context, isMobile }) => {
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  const preview = page.frameLocator('iframe[title="应用预览"]')
  await page.goto('/')
  await compose(page).fill('创建表单')
  await button('开始构建').click()
  await expect(preview.locator('h1')).toHaveText('测试页')
  if (isMobile) await button('对话').click()
  await page.getByLabel('继续描述需求').fill('更新标题')
  await button('发送').click()
  await expect(preview.locator('h1')).toHaveText('新版')
  const [other] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name:'在新标签页打开当前应用' }).click(),
  ])
  const app = other.frameLocator('iframe[title="应用预览"], iframe[title="应用"]')
  async function save(value:string) {
    await other.bringToFront()
    await app.getByLabel('待保存').fill(value)
    const saved = other.waitForResponse(r => r.url().endsWith('/data') && r.request().method() === 'PUT')
    await app.getByRole('button', { name:'保存', exact:true }).click()
    expect((await saved).status()).toBe(200)
    await page.bringToFront()
  }
  await page.bringToFront()
  await button('版本历史').click()
  await page.locator('.history-entry').filter({ hasText:'版本 1' }).click()
  await expect(preview.locator('h1')).toHaveText('测试页')
  await previewPainted(page)
  const input = preview.getByLabel('待保存')
  await input.fill('未提交')
  await button('恢复此版').click()
  const dialog = page.getByRole('dialog', { name:'恢复版本' })
  await expect(dialog.getByText(/备份只包含导出时已保存的数据/)).toBeVisible()
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await save('第一条')
  const [file] = await Promise.all([page.waitForEvent('download'), button('导出当前数据').click()])
  expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual({ answer:'第一条' })
  await save('第二条')
  await page.route('**/versions/*/restore', route => route.abort('failed'), { times:1 })
  const failed = page.waitForEvent('requestfailed', request => request.url().endsWith('/restore'))
  await button('确认恢复').click()
  await failed
  await expect(button('恢复此版')).toBeEnabled()
  await expect(input).toHaveValue('未提交')
  await button('恢复此版').click()
  await button('确认恢复').click()
  await expect(page.locator('.past-note')).toHaveCount(0)
  await expect(preview.locator('h1')).toHaveText('测试页')
  await expect(preview.locator('output')).toHaveText('第二条')
})
