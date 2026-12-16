import { setTimeout as delay } from 'node:timers/promises'
import { compose, expect, previewPainted, test } from './session.ts'

test('恢复中阻止旧页输入，冲突后保留草稿，成功后首笔编辑可保存', async ({ page, isMobile }) => {
  test.setTimeout(30000)
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  const iframe = page.locator('.canvas iframe')
  const frame = iframe.contentFrame()
  const input = frame.getByLabel('待保存')
  const heading = frame.locator('h1')
  await page.goto('/')
  await compose(page).fill('创建表单')
  await button('开始构建').click()
  await expect(heading).toHaveText('测试页')
  if (isMobile) await button('对话').click()
  await page.getByLabel('继续描述需求').fill('更新标题')
  await button('发送').click()
  await expect(heading).toHaveText('新版')
  await button('版本历史').click()
  await page.locator('.history-entry').filter({ hasText:'版本 1' }).click()
  await expect(heading).toHaveText('测试页')
  await previewPainted(page)
  await input.fill('草稿')

  let conflict = true
  const path = '**/versions/*/restore'
  let release: () => void
  await page.route(path, async route => {
    await Promise.all([delay(250), new Promise<void>(resolve => { release = resolve })])
    if (conflict) await route.fulfill({ status:409, json:{ code:'conflict', message:'版本冲突' } })
    else await route.continue()
  })
  async function attempt(draft:string) {
    const box = await input.boundingBox()
    if (!box) throw Error('预览输入框不可见')
    await button('恢复此版').click()
    const requested = page.waitForRequest(path)
    await button('确认恢复').click()
    await requested
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    await page.mouse.click(box.x + 10, box.y + 10)
    await page.keyboard.type('x')
    await input.evaluate(el => el.focus())
    await page.keyboard.type('y')
    await expect(input).toHaveValue(draft)
    await expect(iframe).toHaveAttribute('inert', '')
    await expect(page.locator('.frame-loading')).toContainText('正在恢复')
    release()
  }
  await attempt('草稿')
  await expect(iframe).not.toHaveAttribute('inert', '')
  await input.click()
  await page.keyboard.press('End')
  await page.keyboard.type('a')
  await expect(input).toHaveValue('草稿a')

  conflict = false
  await page.route('**/sandbox', async route => {
    await delay(500)
    await route.continue()
  })
  await attempt('草稿a')
  await expect(page.locator('.past-note')).toHaveCount(0)
  await expect(iframe).toHaveAttribute('inert', '')
  await expect(page.locator('.frame-loading')).toHaveCount(0)
  await input.click()
  await page.keyboard.type('first')
  await expect(input).toHaveValue('first')
  const saved = page.waitForResponse(res => res.request().method() === 'PUT' && res.url().endsWith('/data'))
  await frame.getByRole('button', { name:'保存', exact:true }).click()
  expect((await saved).ok()).toBe(true)
  await page.reload()
  await expect(frame.locator('output')).toHaveText('first')
})
