import { expect, previewPainted } from './session.ts'
import { preview, test } from './manual-session.ts'

test('独立页取消返回编辑和刷新均保留表单，保存后刷新和搜索返回不再提示', async ({ page, manualURL, context }) => {
  const errors:string[] = []
  context.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  context.on('weberror', event => errors.push(event.error().message))
  await page.goto(manualURL)
  await page.getByRole('button', { name:/^空白副本/ }).click()
  await page.getByRole('dialog').getByRole('button', { name:/发稿清单/ }).click()
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
  await previewPainted(page)
  const editorURL = page.url()
  const [alone] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name:'在新标签页打开当前应用' }).click(),
  ])
  const dialogs:string[] = []
  alone.on('dialog', async dialog => {
    dialogs.push(dialog.type())
    await dialog.dismiss()
  })
  const frame = alone.locator('.standalone iframe')
  const app = preview(alone)
  const back = alone.getByRole('link', { name:'返回编辑' })
  const title = app.locator('#title')
  const article = '周五稿件'
  await title.fill(article)
  const standaloneURL = alone.url()
  await expect(frame).toHaveAttribute('data-form-draft', 'true')
  await back.click()
  await expect.poll(() => dialogs).toEqual(['beforeunload'])
  await expect(alone).toHaveURL(standaloneURL)
  await expect(title).toHaveValue(article)

  await alone.evaluate(() => location.reload())
  await expect.poll(() => dialogs).toEqual(['beforeunload', 'beforeunload'])
  await expect(title).toHaveValue(article)
  await app.locator('#date').fill('2028-04-05')
  const saved = alone.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/data'))
  await app.locator('#save').click()
  expect((await saved).ok()).toBe(true)
  await expect(frame).toHaveAttribute('data-form-draft', 'false')
  await alone.reload()
  await expect(app.locator('#records')).toContainText(article)
  await app.locator('#search').fill('周五')
  await expect(frame).toHaveAttribute('data-edited', 'true')
  await back.click()
  await expect(alone).toHaveURL(editorURL)
  await expect(preview(alone).locator('#records')).toContainText(article)
  await alone.goBack()
  await expect(alone).toHaveURL(standaloneURL)
  await expect(alone.locator('.standalone')).toBeVisible()
  await expect(app.locator('#records')).toContainText(article)
  await alone.goForward()
  await expect(alone).toHaveURL(editorURL)
  await previewPainted(alone)
  expect(dialogs).toEqual(['beforeunload', 'beforeunload'])
  expect(errors).toEqual([])
  await alone.close()
})
