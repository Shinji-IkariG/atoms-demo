import { waitForAppSurface } from './app-surface.ts'
import { compose, expect, previewPainted, test } from './session.ts'

const instruction = '将留言归纳为三条建议，保留末尾的活动主题。'
const input = '展览留言：' + '希望增加互动体验。'.repeat(400) + '活动主题：星空'

test('长留言仅授权一次，拒绝下一次请求不发送', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:568 })
  const errors:string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  const calls:unknown[] = []
  await page.route('**/content', route => {
    const body = route.request().postDataJSON()
    calls.push(body)
    return route.fulfill({ json:{ id:body.id, text:'模拟建议' } })
  })
  await page.route('**/api/projects/*/workspace', async route => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.active) {
      json.contentEnabled = true
      Object.assign(json.active, { contentAI:true, files:{
        html:'<button>申请</button><output></output>',
        css:'',
        js:`document.querySelector('button').onclick = () =>
          appAI.generate(${JSON.stringify({instruction,input})}).then(text => document.querySelector('output').textContent = text, error => document.querySelector('output').textContent = error.message)`,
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
  await waitForAppSurface(request)
  await request.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toHaveAccessibleDescription(/仅本次.*指令和输入全文.*模型生成内容.*拒绝则不发送/)
  await expect(dialog.getByText(/下次发送仍需确认/)).toBeInViewport({ ratio:1 })
  await expect(dialog.getByText(instruction)).toBeInViewport({ ratio:1 })
  const fields = dialog.getByRole('region')
  expect(await fields.locator('pre').allTextContents()).toEqual([instruction,input])
  await fields.evaluate(el => { el.scrollTop = el.scrollHeight })
  expect(await fields.evaluate(el => el.scrollWidth <= el.clientWidth &&
    el.lastElementChild!.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 1)).toBe(true)
  const send = dialog.getByRole('button', { name:'确认并发送' })
  await expect(send).toBeInViewport({ ratio:1 })
  expect(calls).toEqual([])
  await send.click()
  const result = frame.locator('output')
  await expect(result).toHaveText('模拟建议')
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => request.evaluate(() => Reflect.get(window,'appAI')?.available)).toBe(true)
  await previewPainted(page)
  await waitForAppSurface(request)
  await request.click()
  await expect(dialog.getByRole('button', { name:'取消' })).toBeFocused()
  await expect(send).toBeEnabled()
  await dialog.getByRole('button', { name:'取消' }).click()
  await expect(result).toContainText('已取消')
  expect(calls).toEqual([{ id:expect.any(String), revision:expect.any(Number), confirmed:true, instruction, input }])
  const persisted = await page.evaluate(markers => [localStorage,sessionStorage].some(storage =>
    markers.some(marker => JSON.stringify(storage).includes(marker))), [instruction,'展览留言'])
  expect(persisted).toBe(false)
  expect(errors).toEqual([])
})
