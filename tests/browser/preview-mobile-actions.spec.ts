import type { Page } from '@playwright/test'
import { compose, expect, previewPainted, test } from './session.ts'
import { waitForAppSurface } from './app-surface.ts'

test('横屏收起对话再转回竖屏仍能预览并继续修改', async ({ page, isMobile }) => {
  test.setTimeout(30000)
  for (const width of isMobile ? [390, 360, 320] : [1470]) {
    await test.step(width + 'px', () => checkRevision(page, isMobile, width))
  }
})

async function checkRevision(page:Page, isMobile:boolean, width:number) {
  const viewport = { width, height:isMobile ? 568 : 835 }
  await page.setViewportSize(viewport)
  await page.goto('/')
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  await compose(page).fill('保存测试')
  await button('开始构建').click()
  const app = page.frameLocator('iframe[title="应用预览"]')
  await expect(app.locator('h1')).toHaveText('测试页')
  await previewPainted(page)
  await waitForAppSurface(app.locator('input'))
  await app.locator('input').fill('文字')
  const save = app.getByRole('button', { name:'保存' })
  if (isMobile) await save.tap()
  else await save.click()
  await expect(app.locator('output')).toHaveText('文字')

  const reply = page.getByRole('textbox', { name:'继续描述需求' })
  if (isMobile) await button('对话').tap()
  await reply.fill('标题改为新版')
  if (isMobile) await page.setViewportSize({ width:844, height:390 })
  await page.getByTitle('收起对话').click()
  await expect(reply).toBeHidden()
  if (isMobile) {
    await page.setViewportSize(viewport)
    await expect(button('工作区')).toHaveAttribute('aria-pressed', 'true')
    await expect(app.locator('output')).toBeInViewport()
    await button('对话').tap()
  } else {
    await page.getByTitle('展开对话').click()
  }
  await expect(reply).toHaveValue('标题改为新版')
  await expect(button('发送')).toBeInViewport({ ratio:1 })
  if (isMobile) await button('发送').tap()
  else await button('发送').click()
  await expect(app.locator('h1')).toHaveText('新版')
  await expect(app.locator('h1')).toBeInViewport()
}
