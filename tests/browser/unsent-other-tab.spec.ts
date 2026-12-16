import type { Page } from '@playwright/test'
import { compose, expect, test } from './session.ts'

async function review(tab: Page) {
  const dialog = tab.getByRole('dialog', { name: '确认初步方案' })
  const open = tab.getByRole('button', { name: '查看初步方案' })
  await expect(dialog.or(open).first()).toBeVisible()
  if (!await dialog.isVisible()) await open.click()
  await expect(dialog.getByLabel('方案反馈')).toBeVisible()
  return dialog
}

test('同一项目两页交错刷新，各自保留未发送的对话草稿和方案反馈', async ({ page, context }) => {
  await page.goto('/')
  await compose(page).fill('做一个便签列表')
  await page.getByRole('button', { name: '先看方案', exact: true }).click()
  await review(page)
  const other = await context.newPage()
  const submissions: string[] = []
  context.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/jobs')) submissions.push(request.url())
  })
  const tabs = [
    { tab: page, message: '增加搜索', feedback: '按日期排序' },
    { tab: other, message: '增加收藏', feedback: '按标题排序' },
  ]
  for (const { tab, message, feedback } of tabs) {
    if (tab === other) await other.goto(page.url())
    const dialog = await review(tab)
    await expect(dialog.getByLabel('方案反馈')).toHaveValue('')
    await dialog.getByLabel('方案反馈').fill(feedback)
    await dialog.getByRole('button', { name: '稍后' }).click()
    await tab.getByRole('button', { name: '放弃计划' }).click()
    await expect(tab.getByLabel('继续描述需求')).toHaveValue('')
    await tab.getByLabel('继续描述需求').fill(message)
    await tab.getByRole('button', { name: '恢复计划和补充' }).click()
  }
  for (const { tab, message, feedback } of tabs) {
    await tab.reload()
    const dialog = await review(tab)
    await expect(dialog.getByLabel('方案反馈')).toHaveValue(feedback)
    await dialog.getByRole('button', { name: '稍后' }).click()
    await tab.getByRole('button', { name: '放弃计划' }).click()
    await expect(tab.getByLabel('继续描述需求')).toHaveValue(message)
  }
  expect(submissions).toEqual([])
})
