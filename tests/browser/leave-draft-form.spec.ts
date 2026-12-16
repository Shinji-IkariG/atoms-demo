import type { Page } from '@playwright/test'
import { expect, previewPainted } from './session.ts'
import { preview, test } from './manual-session.ts'

for (const save of [false, true]) {
  test(save ? '未提交可取消离开，写入成功后可返回项目库' : '只搜索时可直接返回项目库', async ({ page, manualURL }) => {
    const errors:string[] = []
    const dialogs:string[] = []
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    page.on('pageerror', error => errors.push(error.message))
    page.on('dialog', async dialog => {
      dialogs.push(dialog.type())
      await dialog.dismiss()
    })
    const { frame, app } = await openCopy(page, manualURL)
    const leave = page.locator('.studio a[aria-label="项目"]')
    await app.locator('#search').fill('测试')
    await expect(frame).toHaveAttribute('data-edited', 'true')
    if (save) {
      const title = app.locator('#title')
      await title.fill('测试稿件')
      await expect(frame).toHaveAttribute('data-form-draft', 'true')
      await leave.click()
      await expect.poll(() => dialogs).toEqual(['beforeunload'])
      await expect(title).toHaveValue('测试稿件')
      await app.locator('#date').fill('2027-01-01')
      const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/data'))
      await app.locator('#save').click()
      expect((await saved).ok()).toBe(true)
      await expect(page.locator('.cloud-state')).toHaveText('数据已保存')
      await expect(frame).toHaveAttribute('data-form-draft', 'false')
      await expect(frame).toHaveAttribute('data-edited', 'true')
    }
    await leave.click()
    await expect(page).toHaveURL(/\/projects$/)
    expect(dialogs).toHaveLength(save ? 1 : 0)
    expect(errors).toEqual([])
  })
}

async function openCopy(page:Page, manualURL:string) {
  await page.goto(manualURL)
  await page.getByRole('button', { name:/^空白副本/ }).click()
  await page.getByRole('dialog').getByRole('button', { name:/发稿清单/ }).click()
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
  await previewPainted(page)
  const frame = page.locator('.studio .canvas iframe')
  const app = preview(page)
  return { frame, app }
}

test('筛选与独立输入不拦截，外部关联字段在未写入时仍受保护', async ({ page, manualURL }) => {
  const { frame, app } = await openCopy(page, manualURL)
  await app.locator('body').evaluate(body => {
    body.insertAdjacentHTML('afterbegin', `
      <input id="standalone">
      <form class="filters"><select><option>A</option><option>B</option></select></form>
      <form id="entry"><input type="search"><button>提交</button></form>
      <input form="entry" id="external">`)
  })
  await app.locator('#standalone').fill('A')
  await app.locator('.filters select').selectOption('B')
  await app.locator('#entry input').fill('B')
  await expect(frame).toHaveAttribute('data-edited', 'true')
  const blocked = () => page.evaluate(() =>
    !window.dispatchEvent(new Event('beforeunload', { cancelable:true })))
  expect(await blocked()).toBe(false)
  await app.locator('#external').fill('C')
  await expect(frame).toHaveAttribute('data-form-draft', 'true')
  await app.locator('#entry button').click()
  await expect(app.locator('#external')).toHaveValue('C')
  expect(await blocked()).toBe(true)
})
