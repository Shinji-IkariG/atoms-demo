import { button, preview, test } from './manual-session.ts'
import { expect, previewPainted } from './session.ts'

test('发稿清单按日期区分同名稿件，改名后重开及切换版本都保留两条记录', async ({ page, manualURL }) => {
  const click = (name:string) => button(page,name).click()
  await page.goto(manualURL)
  await page.getByRole('button',{ name:/试用已生成应用/ }).click()
  await page.getByRole('dialog').getByRole('button',{ name:/发稿清单/ }).click()
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
  const app = preview(page)
  const rows = app.locator('#records li')
  const title = app.locator('#title')
  const date = app.locator('#date')
  const dates = ['2028-05-01','2028-05-08'] as const
  const original = '五月书单'
  const revised = '五月书单首期'

  async function save() {
    const saved = page.waitForResponse(r => r.url().endsWith('/data') && r.request().method() === 'PUT')
    await app.locator('#save').click()
    expect((await saved).status()).toBe(200)
    await expect(title).toHaveValue('')
  }
  async function verify(first:string) {
    await expect(rows).toHaveCount(2)
    await expect(rows.locator('time')).toHaveText([...dates])
    await expect(rows.locator('.name')).toHaveText([first,original])
    await previewPainted(page)
  }

  await expect(title).toBeVisible()
  await previewPainted(page)
  // 逆序添加，让列表首行与写入顺序不同。
  for (const day of [...dates].reverse()) {
    await title.fill(original)
    await date.fill(day)
    await save()
  }
  await verify(original)
  await click('代码')
  await click('style.css')
  await page.getByLabel('源代码').press('Control+End')
  await page.keyboard.insertText('\n#records { padding-bottom: 17px; }')
  await click('保存版本')
  await expect(button(page,'版本历史')).toContainText('v2')
  await expect(app.locator('#records')).toHaveCSS('padding-bottom','17px')
  await verify(original)

  await rows.first().getByRole('button',{ name:'编辑' }).click()
  await expect(date).toHaveValue(dates[0])
  await expect(title).toHaveValue(original)
  await title.fill(revised)
  await save()
  await verify(revised)
  await page.reload()
  await verify(revised)
  await click('版本历史')
  await page.getByRole('dialog').getByText('版本 1',{ exact:true }).click()
  await expect(button(page,'恢复此版')).toBeVisible()
  await expect(app.locator('#records')).not.toHaveCSS('padding-bottom','17px')
  await verify(revised)
  await click('返回当前')
  await expect(app.locator('#records')).toHaveCSS('padding-bottom','17px')
  await verify(revised)
})
