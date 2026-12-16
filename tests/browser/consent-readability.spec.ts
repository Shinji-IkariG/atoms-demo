import { compose, expect, previewPainted, test } from './session.ts'

const instruction = '保留分段\n\n' + '逐段整理。'.repeat(50)
const input = '第一段\n\n' + 'W'.repeat(3800) + '\n末段'

test('长请求可用键盘核对到末段，取消后仍可手动编辑', async ({ page, isMobile }) => {
  const errors:string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  let calls = 0
  await page.route('**/content', route => {
    calls++
    return route.fulfill({ json:{} })
  })
  await page.route('**/api/projects/*/workspace', async route => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.active) {
      json.contentEnabled = true
      json.project.title = '长标题'.repeat(18)
      Object.assign(json.active, { contentAI:true, files:{
        html:'<button>申请</button><textarea></textarea>',
        css:'',
        js:`document.querySelector('button').onclick = () =>
          appAI.generate(${JSON.stringify({instruction,input})}).catch(() => {})`,
      } })
    }
    await route.fulfill({ response, json })
  })
  await page.goto('/')
  await compose(page).fill('保存测试')
  await page.getByRole('button', { name:'开始构建' }).click()
  const frame = page.frameLocator('iframe[title="应用预览"]')
  const request = frame.locator('button')
  await expect.poll(() => request.evaluate(() => Reflect.get(window,'appAI')?.available)).toBe(true)
  await previewPainted(page)
  await request.click()
  const dialog = page.getByRole('dialog')
  const cancel = dialog.getByText('取消')
  await expect(cancel).toBeFocused()
  if (isMobile) await page.setViewportSize({ width:320, height:320 })
  const fields = dialog.getByRole('region', { name:'本次发送的指令和输入文本' })
  expect(await fields.locator('pre').allTextContents()).toEqual([instruction,input])
  expect(await fields.evaluate(el => el.clientHeight)).toBeGreaterThan(60)
  await expect(dialog.getByText(/使用个人账户额度/)).toBeInViewport({ ratio:1 })
  await page.keyboard.press('Shift+Tab')
  await expect(fields).toBeFocused()
  await page.keyboard.press('End')
  await expect.poll(() => fields.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(1)
  expect(await fields.evaluate(el => el.scrollWidth)).toBe(await fields.evaluate(el => el.clientWidth))
  await expect(cancel).toBeInViewport({ ratio:1 })
  await expect(dialog.getByText('确认并发送')).toBeInViewport({ ratio:1 })
  await page.keyboard.press('Tab')
  await expect(cancel).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  await frame.locator('textarea').fill('手动整理')
  await expect(frame.locator('textarea')).toHaveValue('手动整理')
  expect(calls).toBe(0)
  expect(errors).toEqual([])
})
