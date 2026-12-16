import { expect } from './session.ts'
import { button, test } from './manual-session.ts'

for (const manual of [false, true]) {
  test((manual ? '手动' : 'AI') + '模式首屏区分临时体验和空白副本', async ({ page, manualURL, isMobile }) => {
    await page.goto(manual ? manualURL : '/')
    const region = page.getByRole('region', { name:'体验应用' })
    const entry = page.getByRole('button', { name:/^空白副本（\d+），试用已生成应用$/ })
    const trials = region.getByRole('button', { name:/^体验/ })
    await expect(trials).toHaveCount(3)
    const summary = (await trials.count()) + ' 个含示例数据'
    for (const trial of await trials.all()) await expect(trial).toHaveAccessibleDescription(summary)
    for (const size of isMobile ? [{ width:390, height:844 }, { width:320, height:568 }] : [page.viewportSize()!]) {
      await page.setViewportSize(size)
      await expect(entry).toBeInViewport({ ratio:1 })
      await expect(region.getByText(summary)).toBeInViewport({ ratio:1 })
      expect(await region.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await entry.press('Enter')
    const picker = page.getByRole('dialog', { name:'试用已生成应用' })
    await expect(picker).toContainText(manual ? '可手动操作' : '每次调用 AI 都需你确认')
    const choices = picker.locator('.quick-choice')
    await expect(choices).toHaveCount(6)
    const label = '空白副本（' + await choices.count() + '）'
    await expect(entry).toHaveText(label)
    await expect(entry).toHaveAccessibleDescription('选择应用，创建不含示例数据的副本')
    await page.keyboard.press('Escape')
    await expect(entry).toBeFocused()
    await button(page,'体验社区维修站').click()
    await expect(page.frameLocator('iframe[title="体验应用"]').locator('body')).toContainText('西厅投影幕')
  })
}
