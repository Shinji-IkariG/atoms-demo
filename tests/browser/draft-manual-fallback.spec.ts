import { verifiedExamples } from '../../server/verified-examples.ts'
import { preview, test } from './manual-session.ts'
import { expect, previewPainted } from './session.ts'

test('手动模式禁用 AI 起草，手写提示常驻，两条草稿重开仍在', async ({ page, manualURL }) => {
  await page.goto(manualURL)
  await page.getByRole('button', { name: /试用已生成应用$/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /社区活动文案台/ }).click()
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
  await previewPainted(page)
  const app = preview(page)
  const generate = app.getByRole('button', { name: 'AI 起草不可用' })
  await expect(generate).toBeDisabled()
  const names = ['春日读书会', '秋日音乐会']
  for (const name of names) {
    if (name !== names[0]) {
      await app.locator('#new').click()
      await app.locator('#yes').click()
    }
    await app.locator('#info').fill(name)
    await expect(app.getByText(/手写活动标题和招募正文/)).toBeVisible()
    await expect(generate).toBeDisabled()
    await app.locator('#headline').fill(name)
    await app.locator('#copy').fill('欢迎参加' + name)
    const saved = page.waitForResponse(r => r.url().endsWith('/data') && r.request().method() === 'PUT')
    await app.locator('#save').click()
    expect((await saved).status()).toBe(200)
  }
  await page.reload()
  await expect(generate).toBeDisabled()
  for (const name of names) {
    await app.locator('#records > *').filter({ hasText: name }).getByText('打开编辑').click()
    await expect(app.locator('#copy')).toHaveValue('欢迎参加' + name)
  }
})

test('启用 AI 时起草发送当前资料和指令，收到结果后可再次起草', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(files => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts', 'allow-forms')
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:99999;background:white'
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = ({ data }) => {
      if (data.type !== 'content-request') return
      port1.postMessage({ type: 'content-result', token: data.token, text: data.input + '\n' + data.instruction.slice(0, 20) })
    }
    frame.onload = () => frame.contentWindow!.postMessage({ type: 'mount', files, values: {}, contentAI: true }, '*', [port2])
    frame.src = '/sandbox'
    document.body.append(frame)
  }, verifiedExamples.drafts.result.files)
  const app = page.frameLocator('iframe[src="/sandbox"]')
  await previewPainted(page)
  await app.locator('#info').fill('春日读书会')
  const generate = app.getByRole('button', { name: 'AI 起草' })
  await generate.click()
  await expect(app.locator('#headline')).toHaveValue('春日读书会')
  await expect(app.locator('#copy')).toHaveValue(/轻松/)
  await expect(generate).toBeEnabled()
})
