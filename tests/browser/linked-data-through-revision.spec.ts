import { randomUUID } from 'node:crypto'
import { expect, previewPainted, test } from './session.ts'

test('带样本追改后从原稿返回排期，恢复旧版复盘仍区分新正文和排期快照', async ({ page }) => {
  test.setTimeout(35000)
  page.setDefaultTimeout(6000)
  const host = (name:string) => page.getByRole('button', { name, exact:true }).click()
  const app = page.frameLocator('iframe[title="应用预览"]')
  const click = (name:string) => app.getByRole('button', { name, exact:true }).click()
  const card = app.locator('.st-calendar article.highlighted')
  const revised = '镜头 1｜5秒｜画面：窗边晾晒的作品｜口播：在窗边等待显色。'
  const result = '已发布，收到三条留言'

  await page.goto('/')
  await host('体验品牌 GEO 工作台')
  await host('保存为项目')
  await host('创建并打开')
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
  await previewPainted(page)
  const root = '/api' + new URL(page.url()).pathname
  const { active, data } = await (await page.request.get(root + '/workspace')).json()
  const [plan] = data.values.editorialWorkspace1.tasks
  expect(plan.text).toContain('叶片落在浅色纸上')
  const files = { ...active.files, css:active.files.css + '\n.snapshot { line-height: 1.8 }' }
  const edit = await page.request.post(root + '/edits', { data:{ id:randomUUID(), baseId:active.id, files } })
  expect(edit.ok()).toBeTruthy()
  const checked = page.waitForResponse('**/versions/*/verification')
  await page.reload()
  await checked
  await previewPainted(page)
  await click('营销日历')
  await app.getByRole('button', { name:/18:30.*用一片叶子/ }).click()
  await card.getByText('查看原稿').click()
  await expect(app.locator('#library-title')).toHaveText(plan.title)
  await click('打开编辑')
  const body = app.getByLabel('正文', { exact:true })
  await expect(body).toHaveValue(plan.text)
  await body.fill(revised)
  await click('审定入库')
  await expect(app.getByText('排期时的稿件与当前版本不同。')).toBeVisible()
  await click('在日历中查看')
  await card.getByText('记录结果').click()
  await app.getByLabel('执行结果', { exact:true }).fill(result)
  await click('保存并标记完成')
  await expect(page.getByText('数据已保存')).toBeVisible()

  async function review() {
    await app.getByRole('button', { name:/^查看记录 .*用一片叶子/ }).click()
    await card.getByText('查看原稿').click()
    await app.getByText('查看纯文本正文').click()
    await expect(app.locator('details .lib-text')).toHaveText(revised)
    await click('返回日历')
    await expect(card.getByRole('heading')).toHaveText(plan.title)
    await expect(card).toContainText(result)
    await card.locator('summary').click()
    await expect(card.locator('.snapshot')).toHaveText(plan.text)
  }
  await review()
  await page.reload()
  await previewPainted(page)
  await host('版本历史')
  await page.locator('.history-entry').filter({ hasText:'版本 1' }).click()
  await host('恢复此版')
  await host('确认恢复')
  await expect(page.locator('.past-note')).toHaveCount(0)
  await expect(app.locator('#active-brand-name')).toHaveText('河畔蓝晒社')
  await previewPainted(page)
  await click('营销日历')
  await review()
})
