import { expect, test } from '@playwright/test'
import { compose, previewPainted } from './session.ts'

// Chromium reports one console error per synthetic check. Assert the full list
// here because the shared session fixture requires an empty list throughout.
const violation = 'Permissions policy violation: focus-without-user-activation is not allowed in this document.'

for (const modal of [true, false]) {
  test(`${modal ? '模态对话框' : '内联详情'}在自动检查与真实预览中的焦点行为`, async ({ page, context }) => {
    const button = (name:string) => page.getByRole('button', { name, exact:true })
    const errors:string[] = []
    context.on('weberror', event => errors.push(event.error().message))
    context.on('request', request => {
      if (new URL(request.url()).hostname !== '127.0.0.1') errors.push('Unexpected external request')
    })
    context.on('console', message => {
      if (['error', 'warning'].includes(message.type())) errors.push(message.text())
    })
    await page.goto('/')
    await compose(page).fill('保存详情')
    const first = page.waitForResponse('**/versions/*/verification')
    await button('开始构建').click()
    await first
    expect(errors).toEqual([])
    if (await page.locator('.mobile-modes').isVisible()) await button('工作区').click()
    await button('代码').click()
    await button('main.js').click()
    await page.getByLabel('源代码').press('Control+End')
    await page.keyboard.insertText(`;
      const details = document.createElement("${modal ? 'dialog' : 'section'}")
      details.setAttribute("aria-label", "保存详情")
      const closeButton = document.createElement("button")
      closeButton.textContent = "关闭"
      details.append(output, closeButton)
      document.querySelector("main").append(details)
      const hide = () => { ${modal ? 'details.close()' : 'details.hidden = true'} }
      hide()
      closeButton.onclick = hide
      document.querySelector("form").addEventListener("submit", () => {
        ${modal ? 'details.showModal()' : 'details.hidden = false'}
      })`)
    const saved = page.waitForResponse('**/versions/*/verification')
    await button('保存版本').click()
    const report = await (await saved).json()
    const expected = modal ? [violation, violation] : []
    expect(errors).toEqual(expected)
    expect(report).toMatchObject({ desktop:{ result:'ok' }, mobile:{ result:'ok' } })
    await button('预览').click()
    await previewPainted(page)
    const app = page.frameLocator('iframe[title="应用预览"]')
    await app.getByLabel('待保存').fill('预览记录')
    await app.getByRole('button', { name:'保存' }).click()
    const details = app.getByRole(modal ? 'dialog' : 'region', { name:'保存详情' })
    await expect(details).toContainText('预览记录')
    const close = details.getByRole('button', { name:'关闭' })
    if (modal) await expect(close).toBeFocused()
    await close.click()
    await expect(details).toBeHidden()
    expect(errors).toEqual(expected)
  })
}
