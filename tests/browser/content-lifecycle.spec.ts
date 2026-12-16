import { waitForAppSurface } from './app-surface.ts'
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
// Allow browser hit testing and keyboard routing to catch up with modal focus changes.
async function afterPaint(page:Page) {
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
}

async function open(page:Page, hidden = false) {
  await page.route('**/api/projects/*/workspace', async route => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.active) {
      json.contentEnabled = true
      Object.assign(json.active, {contentAI:true, files})
    }
    await route.fulfill({ response, json })
  })
  await page.route('**/api/projects/*/versions/*', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json:{...await response.json(), contentAI:true, files} })
  })
  const calls:string[] = []
  const gate = Promise.withResolvers<void>()
  await page.route('**/content', async route => {
    const {id} = route.request().postDataJSON()
    calls.push(id)
    await gate.promise
    await route.fulfill({ json:{id,text:'完成'} })
  })
  if (hidden) await page.addInitScript(() => {
    if (window === top && location.pathname.startsWith('/projects/') && !sessionStorage.getItem('mountedHidden')) {
      sessionStorage.setItem('mountedHidden','1')
      Object.defineProperty(document, 'hidden', {configurable:true,value:true})
    }
  })
  await page.goto('/')
  await compose(page).fill('保存测试')
  await page.getByRole('button', {name:'开始构建'}).click()
  const frame = page.frameLocator('iframe[title="应用预览"]')
  const button = frame.locator('button')
  const access = () => button.evaluate(() => Reflect.get(window, 'appAI').available)
  await expect.poll(access).toBe(!hidden)
  const dialog = page.getByRole('dialog')
  return { button, access, output:frame.locator('output'), dialog, confirm:dialog.getByText('确认并发送'), calls, gate }
}

test('预览与确认按钮同坐标连点不会发送，重新申请后可用回车确认', async ({page,isMobile}) => {
  await page.clock.install()
  const {button, output, dialog, confirm, calls, gate} = await open(page)
  await button.evaluate(element => {
    element.style.cssText = 'position:fixed;inset:0;width:100%;height:100%'
  })
  // Measure the host target, then return to the same preview with consent already unlocked.
  await button.click()
  await expect(confirm).toBeEnabled()
  const box = (await confirm.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.keyboard.press('Escape')
  await expect(output).toHaveText('已取消生成。')

  await expect(dialog).toHaveCount(0)
  await afterPaint(page)
  await button.click({trial:true})
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000))
  const tap = () => isMobile ? page.touchscreen.tap(x,y) : page.mouse.click(x,y)
  await tap()
  await expect(confirm).toBeVisible()
  expect(await confirm.evaluate((el, [x,y]) => document.elementFromPoint(x,y) === el, [x,y] as const)).toBe(true)
  await tap()
  await page.clock.fastForward(449)
  const cancel = dialog.getByText('取消',{exact:true})
  await expect(cancel).toBeEnabled()
  await expect(confirm).toBeDisabled()
  expect(calls).toHaveLength(0)
  await page.clock.fastForward(1)
  await expect(confirm).toBeEnabled()
  await cancel.focus()
  await page.keyboard.press('Tab')
  await expect(confirm).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(() => calls.length).toBe(1)
  gate.resolve()
  await expect(output).toHaveText('已取消生成。完成')
  expect(calls).toHaveLength(1)
})

test('确认前等待超过75秒，确认后仍可收到唯一结果', async ({page}) => {
  await page.clock.install()
  const {button, output, dialog, confirm, calls, gate} = await open(page)
  await button.click()
  await expect(dialog.getByText('取消')).toBeFocused()
  await expect(dialog.locator('.content-origin')).toHaveText(await page.locator('.project-name h1').innerText() + ' · v1')
  await page.clock.fastForward(80000)
  await expect(output).toBeEmpty()
  expect(calls).toHaveLength(0)
  const position = await dialog.getByText('取消').boundingBox()
  await confirm.dblclick()
  await expect.poll(() => calls.length).toBe(1)
  await expect(confirm).toBeDisabled()
  expect(await dialog.getByText('停止生成').boundingBox()).toEqual(position)
  await page.clock.fastForward(70000)
  gate.resolve()
  await expect(output).toHaveText('完成')
  await expect(dialog).toHaveCount(0)
  expect(calls).toHaveLength(1)
})

test('确认后75秒中止且不投递迟到结果', async ({page}) => {
  await page.clock.install()
  const {button, output, confirm, calls, gate} = await open(page)
  await button.click()
  await confirm.click()
  await expect.poll(() => calls.length).toBe(1)
  await page.clock.fastForward(75001)
  gate.resolve()
  await expect(output).toHaveText('生成超时，请稍后再试。')
})

test('后台首次挂载、移动切换与缓存恢复，撤权和全屏取消均不发送', async ({page,isMobile}) => {
  const {button, access, output, dialog, confirm, calls, gate} = await open(page,true)
  gate.resolve()
  await page.evaluate(() => {
    Reflect.deleteProperty(document,'hidden')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(access).toBe(true)
  if (isMobile) {
    await page.getByRole('button',{name:'对话',exact:true}).click()
    await expect.poll(access).toBe(false)
    await page.getByRole('button',{name:'工作区',exact:true}).click()
    await expect.poll(access).toBe(true)
  }
  await previewPainted(page)
  await waitForAppSurface(button)
  await button.click()
  await expect(confirm).toBeVisible()
  await button.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})))
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})))
  await expect(dialog).toHaveCount(0)
  await expect.poll(access).toBe(false)
  // main.tsx reloads the workspace on BFCache restoration.
  const restored = page.waitForEvent('load')
  await page.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})) })
  await restored
  await expect.poll(access).toBe(true)
  if (!isMobile) {
    await page.getByTitle('全屏工作区').click()
    await expect(page.getByTitle('退出全屏')).toBeInViewport()
  }
  await previewPainted(page)
  await waitForAppSurface(button)
  await button.click()
  await expect(confirm).toBeVisible()
  await expect(dialog.getByText('取消')).toBeFocused()
  await afterPaint(page)
  await page.keyboard.press('Escape')
  await expect(output).toContainText('已取消生成')
  if (!isMobile) await expect(page.getByTitle('退出全屏')).toBeVisible()
  expect(calls).toHaveLength(0)
})

test('历史版即使标记可生成也不能申请', async ({page,isMobile}) => {
  const {button, access, output, calls, gate} = await open(page)
  gate.resolve()
  if (isMobile) await page.getByRole('button',{name:'对话',exact:true}).click()
  await page.getByLabel('继续描述需求').fill('更新标题')
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await expect(page.getByTitle('版本历史')).toContainText('v2')
  await page.getByTitle('版本历史').click()
  await page.getByRole('dialog').getByText('版本 1',{exact:true}).click()
  await expect(page.getByText('恢复此版')).toBeVisible()
  await expect.poll(access).toBe(false)
  await previewPainted(page)
  await button.click()
  await expect(output).toContainText('不可用')
  expect(calls).toHaveLength(0)
})

test('失焦中止在途请求，恢复焦点后必须重新操作', async ({page}) => {
  const {button, access, output, dialog, confirm, calls, gate} = await open(page)
  await button.click()
  await confirm.click()
  await expect.poll(() => calls.length).toBe(1)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hasFocus', {configurable:true,value:() => false})
    window.dispatchEvent(new Event('blur'))
  })
  await expect(dialog).toHaveCount(0)
  await expect.poll(access).toBe(false)
  await expect(output).toHaveText('已取消生成。')
  gate.resolve()
  await page.evaluate(() => {
    Reflect.deleteProperty(document,'hasFocus')
    window.dispatchEvent(new Event('focus'))
  })
  await expect.poll(access).toBe(true)
  await button.click()
  await expect(confirm).toBeVisible()
  expect(calls).toHaveLength(1)
  await confirm.click()
  await expect(output).toHaveText('已取消生成。完成')
  expect(new Set(calls).size).toBe(2)
})
