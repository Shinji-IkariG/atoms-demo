import { expect, test, type Page } from '@playwright/test'
import { compose } from './session.ts'

function observe(page: Page) {
  const errors: string[] = []
  const starts: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => {
    if (msg.type() === 'error' && !/^Failed to load resource: .*40[13] /.test(msg.text())) errors.push(msg.text())
  })
  page.on('request', req => {
    if (req.method() === 'POST' && req.url().endsWith('/jobs')) starts.push(req.postDataJSON().id)
  })
  return { errors, starts }
}

const denied = (status: number) => ({ status, contentType:'text/html', body:'private gateway detail' })
const focus = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')))

test('方案拟定中登录过期，暂停轮询，手动补查原任务', async ({ page }) => {
  const { errors, starts } = observe(page)
  await page.goto('/')
  await compose(page).fill('制作便签')
  await page.getByRole('button', { name:'创建草稿' }).click()
  await expect(page.getByLabel('需求描述')).toHaveValue('制作便签')
  let expired = true
  const reads: string[] = []
  await page.route('**/events', r => r.fulfill({ contentType:'text/event-stream', body:'retry: 60000\n\n' }))
  await page.route('**/projects/*/jobs/*', r => {
    reads.push(r.request().url().split('/').pop()!)
    return expired ? r.fulfill(denied(401)) : r.continue()
  })
  await page.getByRole('button', { name:'先看方案', exact:true }).click()
  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  await expect(dialog).toBeVisible()
  await focus(page)
  const alert = dialog.getByRole('alert').filter({ hasText:'重新验证' })
  const link = alert.getByRole('link', { name:'在新标签页验证' })
  await expect(link).toBeInViewport()
  const retry = alert.getByRole('button', { name:'重试' })
  await expect(retry).toBeInViewport()
  expect(await alert.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await expect(link).toHaveAttribute('href','/')
  await expect(link).toHaveAttribute('target','_blank')
  await expect(link).toHaveAttribute('rel','noopener noreferrer')
  await expect(alert).not.toContainText('private')
  await page.waitForTimeout(2800)
  expect(reads).toEqual(starts)
  expired = false
  await retry.click()
  await expect(dialog.getByRole('button', { name:'批准并构建' })).toBeEnabled()
  expect(starts).toHaveLength(1)
  expect(new Set(reads)).toEqual(new Set(starts))
  expect(errors).toEqual([])
})

test('终态同步被拒，激活窗口仅补查工作区，保留草稿和旧版输入', async ({ page, isMobile }) => {
  const { errors, starts } = observe(page)
  await page.goto('/')
  await compose(page).fill('输入测试')
  await page.getByLabel('开始构建').click()
  const input = page.frameLocator('iframe[title="应用预览"]').getByLabel('待保存')
  await input.fill('还没写完')
  if (isMobile) await page.getByRole('button', { name:'对话', exact:true }).click()
  let blocked = true
  let reads = 0
  await page.route('**/workspace', r => {
    reads++
    return blocked ? r.fulfill(denied(403)) : r.continue()
  })
  const draft = page.getByLabel('继续描述需求')
  await draft.fill('等待补充')
  await draft.press('Control+Enter')
  await expect(page.getByRole('switch', { name:'跟随智能体' })).toBeVisible()
  await draft.fill('稍后继续')
  const alert = page.getByRole('alert').filter({ hasText:'入口' })
  await expect(alert).toBeInViewport({ timeout:7500 })
  await expect(alert).not.toContainText('private')
  await expect(alert.getByRole('link')).toHaveCount(0)
  await expect(alert.getByRole('button', { name:'重试' })).toBeInViewport()
  const jobReads: string[] = []
  page.on('request', r => { if (r.url().endsWith('/jobs/' + starts[1])) jobReads.push(r.url()) })
  await page.waitForTimeout(2800)
  expect(reads).toBe(1)
  blocked = false
  await focus(page)
  await expect(page.getByRole('alert')).toContainText('请先复制未保存的输入')
  await expect(draft).toHaveValue('稍后继续')
  if (isMobile) await page.locator('.mobile-modes').getByText('工作区').click()
  await expect(input).toHaveValue('还没写完')
  expect(reads).toBe(2)
  expect(jobReads).toEqual([])
  expect(starts).toHaveLength(2)
  expect(errors).toEqual([])
})
