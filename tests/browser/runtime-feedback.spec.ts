import type { Page } from '@playwright/test'
import { button, preview, test } from './manual-session.ts'
import { compose, expect, previewPainted } from './session.ts'

async function trigger(page: Page) {
  await previewPainted(page)
  await preview(page).locator('body').evaluate(body => {
    const action = document.createElement('button')
    action.textContent = '测试异常'
    action.style.cssText = 'position:fixed;top:40%;left:30%;z-index:99999'
    action.onclick = () => {
      action.textContent = '已操作'
      window.addEventListener('error', event => event.preventDefault(), { once:true })
      throw new Error('private-test-detail')
    }
    body.append(action)
  })
  await expect(page.getByText(/应用运行时遇到错误/)).toHaveCount(0)
  await preview(page).getByText('测试异常').click()
  await expect(page.getByText(/应用运行时遇到错误/)).toBeVisible()
  await expect(button(page,'重新载入')).toBeVisible()
}

test('点击后异常只追加通用草稿，历史版本不可追改', async ({ page, isMobile }) => {
  await page.goto('/')
  await compose(page).fill('创建表单')
  const first = page.waitForResponse('**/versions/*/verification')
  await button(page,'开始构建').click()
  await expect(preview(page).locator('h1')).toHaveText('测试页')
  await first
  const field = page.getByLabel('继续描述需求')
  if (isMobile) await button(page,'对话').click()
  await field.fill('更新标题')
  const second = page.waitForResponse('**/versions/*/verification')
  await button(page,'发送').click()
  await expect(preview(page).locator('h1')).toHaveText('新版')
  await second
  if (isMobile) await button(page,'对话').click()
  await field.fill('保留草稿')
  if (isMobile) await button(page,'工作区').click()
  const posts:string[] = []
  page.on('request', req => { if (req.method() === 'POST') posts.push(req.url()) })
  await trigger(page)
  const feedback = button(page,'带到追改')
  await expect(feedback).toBeInViewport()
  await feedback.click()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('保留草稿\n\n请修复应用运行时出现的错误，保留已有数据。触发错误的操作是（请补充实际操作）：')
  if (isMobile) await button(page,'工作区').click()
  await expect(preview(page).getByText('已操作')).toBeVisible()
  expect(posts).toEqual([])
  await button(page,'版本历史').click()
  await page.getByRole('dialog', {name:'查看历史版本'}).getByText('版本 1', {exact:true}).click()
  await expect(preview(page).locator('h1')).toHaveText('测试页')
  await trigger(page)
  await expect(feedback).toHaveCount(0)
})

test('手动模式异常只提供重新载入', async ({page, manualURL}) => {
  await page.goto(manualURL)
  await page.getByRole('button', { name:/^空白副本（\d+），试用已生成应用$/ }).click()
  await page.getByRole('dialog').getByRole('button', { name:/发稿清单/ }).click()
  await expect(preview(page).locator('#title')).toBeVisible()
  await trigger(page)
  await expect(button(page,'带到追改')).toHaveCount(0)
})
