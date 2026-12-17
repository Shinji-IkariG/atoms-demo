import { expect, test } from './session.ts'

for (const move of [false, true]) {
  test(`键盘重试失败后${move ? '保留用户移走的焦点' : '仍可原位重试'}`, async ({ page }) => {
    let probes = 0
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/health', async route => {
      if (++probes === 2) await gate
      await route.abort('failed')
    })
    await page.goto('/')
    const retry = page.locator('.connection-recovery button')
    await expect(retry).toHaveText('重新检查')
    await retry.focus()
    await page.keyboard.press('Enter')
    try {
      await expect(retry).toHaveText('检查中…')
      await expect(retry).toBeDisabled()
      await expect(retry).toBeFocused()
      await page.keyboard.press('Enter')
      await page.keyboard.press('Space')
      if (move) await page.keyboard.press('Tab')
    } finally {
      release()
    }
    await expect(retry).toBeEnabled()
    await expect(retry).toBeInViewport()
    expect(probes).toBe(2)
    if (move) {
      await expect(page.getByRole('group', { name:'补充需求' }).getByRole('button').first()).toBeFocused()
    } else {
      await expect(retry).toBeFocused()
      await page.keyboard.press('Enter')
      await expect.poll(() => probes).toBe(3)
      await expect(retry).toBeEnabled()
    }
  })
}
