import { compose, expect, previewPainted, test } from './session.ts'

test('预览连续申请时回车取消，显式选择发送后焦点移到停止和返回', async ({page}) => {
  await page.route('**/api/projects/*/workspace', async route => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.active) {
      json.contentEnabled = true
      Object.assign(json.active, {contentAI:true, files:{
        html:'<button>申请</button><output></output>',
        css:'button { position:fixed; inset:40%; }',
        js:`
          document.querySelector('button').onclick = async () => {
            try { await appAI.generate({instruction:'改写',input:'原文'}) }
            catch (error) { document.querySelector('output').textContent += error.message }
          }
        `,
      }})
    }
    await route.fulfill({ response, json })
  })
  let calls = 0
  const gate = Promise.withResolvers<void>()
  await page.route('**/content', async route => {
    calls++
    await gate.promise
    await route.fulfill({ json:{} })
  })
  await page.goto('/')
  await compose(page).fill('保存测试')
  await page.getByRole('button', {name:'开始构建'}).click()
  const frame = page.frameLocator('iframe[title="应用预览"]')
  const request = frame.locator('button')
  const dialog = page.getByRole('dialog')
  const send = dialog.getByText('确认并发送')
  for (let i = 1; i <= 6; i++) {
    if (i > 1) await page.reload()
    await expect(request).toBeVisible()
    await expect.poll(() => request.evaluate(() => Reflect.get(window,'appAI')?.available)).toBe(true)
    await previewPainted(page)
    await request.click()
    await expect(dialog.getByText('取消')).toBeFocused()
    if (i === 1) await expect(send).toBeEnabled()
    await page.keyboard.press('Enter')
    await expect(frame.locator('output')).toHaveText('已取消生成。')
    await expect(page.locator('iframe[title="应用预览"]')).toBeFocused()
    expect(calls).toBe(0)
  }
  await request.click()
  await expect(dialog.getByText('取消')).toBeFocused()
  await expect(send).toBeEnabled()
  await page.keyboard.press('Tab')
  await expect(send).toBeFocused()
  await page.keyboard.press('Enter')
  try {
    await expect(dialog.getByText('停止生成')).toBeFocused()
  } finally {
    gate.resolve()
  }
  await expect(dialog.getByText('返回应用')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('iframe[title="应用预览"]')).toBeFocused()
  expect(calls).toBe(1)
})
