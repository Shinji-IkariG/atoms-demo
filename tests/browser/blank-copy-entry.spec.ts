import { expect, previewPainted } from './session.ts'
import { preview, test } from './manual-session.ts'

test('首页区分带数据的体验和空白副本', async ({ page, manualURL, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:640 })
  const errors:string[] = []
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(manualURL)
  const region = page.getByRole('region', { name:'体验应用' })
  const entry = page.getByRole('button', { name:/^空白副本（\d+），试用已生成应用$/ })
  await expect(entry).toHaveText('空白副本（6）')
  await expect(entry).toHaveAccessibleDescription('选择应用，创建不含示例数据的副本')
  await expect(region.getByText('3 个含示例数据')).toBeVisible()
  const trials = region.getByRole('button', { name:/^体验/ })
  await expect(trials).toHaveCount(3)
  for (const trial of await trials.all()) await expect(trial).toHaveAccessibleDescription('3 个含示例数据')
  expect(await region.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await entry.press('Enter')
  const picker = page.getByRole('dialog', { name:'试用已生成应用' })
  await expect(picker.getByRole('heading', { name:'从空白副本开始' })).toBeVisible()
  await expect(picker.locator('.quick-choice')).toHaveCount(6)
  await picker.getByRole('button', { name:/社区维修站/ }).click()
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
  await previewPainted(page)
  await expect(preview(page).locator('body')).toContainText('社区维修站')
  await expect(preview(page).locator('body')).not.toContainText('西厅投影幕')
  expect(errors).toEqual([])
})
