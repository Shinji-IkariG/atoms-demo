import { setTimeout as delay } from 'node:timers/promises'
import { compose, expect, test } from './session.ts'

for (const conflict of [false, true]) {
  test('恢复期间保持历史打开，恢复' + (conflict ? '冲突' : '成功') + '后可切换版本', async ({ page, isMobile }) => {
    const button = (name:string) => page.getByRole('button', { name, exact:true })
    const heading = page.frameLocator('.canvas iframe').locator('h1')
    const history = page.getByRole('dialog', { name:'查看历史版本' })
    const second = history.locator('.history-entry').filter({ hasText:'版本 2' })
    await page.goto('/')
    await compose(page).fill('创建表单')
    await button('开始构建').click()
    await expect(heading).toHaveText('测试页')
    if (isMobile) await button('对话').click()
    await page.getByLabel('继续描述需求').fill('更新标题')
    await button('发送').click()
    await expect(heading).toHaveText('新版')
    await button('版本历史').click()
    await history.locator('.history-entry').filter({ hasText:'版本 1' }).click()
    await expect(heading).toHaveText('测试页')

    const path = '**/versions/*/restore'
    const gate = Promise.withResolvers<void>()
    await page.route(path, async route => {
      await gate.promise
      if (conflict) await route.fulfill({ status:409, json:{ code:'conflict', message:'版本冲突' } })
      else await route.continue()
    })
    await button('恢复此版').click()
    const requested = page.waitForRequest(path)
    await button('确认恢复').click()
    await requested
    try {
      await delay(300)
      await button('版本历史').click()
      await expect(history.getByRole('status')).toContainText('完成后可切换版本')
      await expect(second).toBeDisabled()
      await expect(button('返回当前 v2')).toBeDisabled()
      await expect(button('从 v2 新建项目')).toBeDisabled()
      await history.getByRole('searchbox').fill('v2')
      if (isMobile) await second.tap({ force:true })
      else {
        await page.keyboard.press('Tab')
        await expect(second).not.toBeFocused()
        await second.press('Enter')
      }
      await expect(history).toBeVisible()
      await button('关闭版本历史').click()
      await button('版本历史').click()
    } finally {
      gate.resolve()
    }
    await expect(second).toBeEnabled()
    await expect(button('从 v2 新建项目')).toBeEnabled()
    if (conflict) await expect(button('返回当前 v2')).toBeEnabled()
    else await expect(button('返回当前 v2')).toHaveCount(0)
    if (isMobile) await second.tap()
    else await second.press('Enter')
    await expect(history).toBeHidden()
    await expect(heading).toHaveText('新版')
  })
}
