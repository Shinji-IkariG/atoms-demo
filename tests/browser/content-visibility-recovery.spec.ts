import type { Page } from '@playwright/test'
import { compose, expect, previewPainted, test } from './session.ts'

// Keep the production host, /sandbox, MessageChannel and appAI implementation.
const files = {
  html:'<button>申请</button><output></output>',
  css:'',
  js:`
    document.querySelector('button').onclick = async () => {
      const output = document.querySelector('output')
      try { output.textContent += await appAI.generate({instruction:'改写',input:'原文'}) }
      catch (error) { output.textContent += error.message }
    }
  `,
}

async function visibility(page:Page, hidden:boolean, delayed = false) {
  await page.evaluate(({hidden, delayed}) => {
    Object.defineProperty(document, 'hidden', {configurable:true, value:hidden})
    Object.defineProperty(document, 'hasFocus', {configurable:true, value:() => false})
    document.dispatchEvent(new Event('visibilitychange'))
    // Chromium can restore focus directly to the child without another host focus event.
    if (delayed) Reflect.deleteProperty(document, 'hasFocus')
  }, {hidden, delayed})
}

test('切回标签时焦点晚于可见性恢复，预览重新申请仍需确认', async ({page}) => {
  let enabled = true
  let calls = 0
  await page.route('**/api/projects/*/workspace', async route => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.active) {
      json.contentEnabled = enabled
      Object.assign(json.active, {contentAI:true, files})
    }
    await route.fulfill({response, json})
  })
  await page.route('**/content', async route => {
    calls++
    await route.fulfill({json:{id:route.request().postDataJSON().id, text:'完成'}})
  })
  async function build() {
    await page.goto('/')
    await compose(page).fill('改写测试')
    await page.getByRole('button', {name:'开始构建'}).click()
    await expect(button).toBeVisible()
    await previewPainted(page)
  }
  const frame = page.frameLocator('iframe[title="应用预览"]')
  const button = frame.locator('button')
  const access = () => button.evaluate(() => Reflect.get(window, 'appAI').available)
  const confirm = page.getByText('确认并发送')
  await build()
  await expect.poll(access).toBe(true)
  for (let i = 0; i < 3; i++) {
    await button.focus()
    await visibility(page, true)
    await expect.poll(access).toBe(false)
    await visibility(page, false, true)
    await expect(button).toBeFocused()
    expect(await page.evaluate(() => document.hasFocus())).toBe(true)
    await expect.poll(access).toBe(true)
  }
  await button.click()
  await expect(confirm).toBeVisible()
  await visibility(page, true)
  await expect(confirm).toHaveCount(0)
  await visibility(page, false)
  await previewPainted(page)
  await expect.poll(access).toBe(false)
  await button.click()
  await expect(frame.locator('output')).toContainText('不可用')
  await visibility(page, false, true)
  await expect.poll(access).toBe(true)
  await button.click()
  await expect(confirm).toBeEnabled()
  expect(calls).toBe(0)
  await confirm.click()
  await expect(frame.locator('output')).toContainText('完成')

  enabled = false
  await build()
  await button.focus()
  await visibility(page, false, true)
  await previewPainted(page)
  await expect.poll(access).toBe(false)
  await button.click()
  await expect(frame.locator('output')).toContainText('不可用')
  expect(calls).toBe(1)
})
