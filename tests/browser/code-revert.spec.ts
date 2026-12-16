import { compose, expect, test } from './session.ts'

test('还原前可取消并保留多个文件，确认后焦点返回当前文件', async ({ page, isMobile }) => {
  const button = (name: string) => page.getByRole('button', { name, exact:true })
  if (isMobile) {
    await page.setViewportSize({ width:320, height:640 })
    await page.emulateMedia({ colorScheme:'dark' })
  }
  await page.goto('/')
  await compose(page).fill('数据保存回归')
  await button('开始构建').click()
  await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页')
  await button('代码').click()
  const editor = page.getByLabel('源代码')
  const reset = button('还原')
  const dialog = page.getByRole('dialog', { name:'还原所有文件？' })
  await expect(reset).toHaveCount(0)
  for (const file of ['index.html', 'style.css']) {
    await button(file).click()
    await editor.press('Control+End')
    await page.keyboard.insertText('草稿' + file)
  }
  await reset.click()
  await expect(button('取消')).toBeFocused()
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(reset).toBeFocused()
  await reset.press('Enter')
  await button('取消').click()
  await expect(reset).toBeFocused()
  for (const file of ['index.html', 'style.css']) {
    await button(file).click()
    await expect(editor).toContainText('草稿' + file)
  }
  await reset.click()
  await page.keyboard.press('Tab')
  await expect(button('确认还原')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(button('style.css')).toBeFocused()
  await expect(reset).toHaveCount(0)
  await expect(button('保存版本')).toBeDisabled()
  await expect(editor).not.toContainText('草稿')
  await button('index.html').click()
  await expect(editor).not.toContainText('草稿')
})
