import type { Page } from '@playwright/test'
import { compose, expect, test } from './session.ts'
import { button, test as manualTest } from './manual-session.ts'

async function checkActions(page: Page, mobile: boolean, manual = false) {
  const draft = button(page, '存为草稿（创建草稿）')
  const direct = button(page, '开始构建')
  const plan = button(page, '先看方案')
  const actions = manual ? [draft] : [draft, direct, plan]
  if (manual) {
    await expect(page.locator('.connection-warning')).toContainText('AI 生成未启用')
    await expect(direct).toHaveCount(0)
    await expect(plan).toHaveCount(0)
  } else {
    await expect(page.locator('.proposal-note')).toContainText('存草稿不调用 AI。方案可修改，确认后再构建。直接构建可能立即调用 AI')
  }
  await compose(page).fill('   ')
  for (const action of actions) await expect(action).toBeDisabled()
  await compose(page).fill('每日便签')
  for (const width of mobile ? [390, 375, 320] : [1470]) {
    await page.setViewportSize({ width, height:mobile ? 640 : 835 })
    await expect(draft.getByText('存为草稿')).toBeVisible()
    for (const action of actions) {
      await expect(action).toBeEnabled()
      await expect(action).toBeInViewport({ ratio:1 })
      const box = (await action.boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(mobile ? 44 : 32)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
}

for (const [name, kind] of [['存为草稿（创建草稿）','draft'], ['先看方案','plan'], ['开始构建','build']] as const) {
  test('首页选择' + name, async ({ page, isMobile }) => {
    await page.goto('/')
    await checkActions(page, isMobile)
    const jobs: string[] = []
    page.on('request', req => {
      if (req.method() === 'POST' && req.url().endsWith('/jobs')) jobs.push(req.postDataJSON().kind)
    })
    await button(page, name).click()
    if (kind === 'draft') await expect(page.getByLabel('需求描述')).toHaveValue('每日便签')
    else if (kind === 'plan') await expect(page.getByRole('dialog', { name:'确认初步方案' })).toBeVisible()
    else await expect(page.getByRole('button', { name:'版本历史' })).toContainText('v1')
    expect(jobs).toEqual(kind === 'draft' ? [] : [kind])
  })
}

manualTest('手工模式只提供草稿', async ({ page, isMobile, manualURL }) => {
  await page.goto(manualURL)
  await checkActions(page, isMobile, true)
  await button(page, '存为草稿（创建草稿）').click()
  await expect(page.getByLabel('需求描述')).toHaveValue('每日便签')
})
