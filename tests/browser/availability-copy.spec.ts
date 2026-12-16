import type { Page } from '@playwright/test'
import type { Availability } from '../../shared/contracts.ts'
import { expect, test } from './session.ts'

async function checkHome(page: Page, mobile: boolean, status: string, service = true) {
  const main = page.locator('main')
  const warning = main.locator('.connection-warning')
  if (status === '已连接') await expect(warning).toHaveCount(0)
  else await expect(warning).toHaveText(`生成服务${status}。可以先存为草稿，稍后再生成。`)
  const billing = '生成使用服务端配置的 API 密钥，按提供方规则计费。成品当前无法调用应用内 AI。'
  if (service) await expect(main.getByText(billing, { exact:true })).toBeVisible()
  else await expect(main).not.toContainText(billing)
  const personal = /个人|Codex 额度|登录账户/
  await expect(main).not.toContainText(personal)
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  if (mobile) await button('打开菜单').click()
  if (service) await expect(page.getByTitle('重新检查生成服务')).toHaveText('API · ' + status)
  await button('使用帮助').click()
  const help = page.getByRole('dialog', { name:'使用帮助' })
  await expect(help).toContainText(service
    ? '拟定方案、构建和 AI 修改使用服务端配置的 API 密钥，费用按 API 提供方的规则计算。一次任务可能调用模型多次。'
    : '生成服务未就绪，请先确认服务状态和计费方式。')
  await expect(help).not.toContainText(personal)
  await help.getByRole('button', { name:'关闭' }).click()
  if (mobile) await button('关闭菜单').click()
}

for (const [reason, label] of [['login','上次授权失败'], ['limit','上次请求受限']] as const) {
  test(`API ${reason} 冷却期间及手动刷新后保留服务计费说明`, async ({ page, isMobile }) => {
    let availability: Availability = reason
    await page.route('**/api/health', route => route.fulfill({
      json:{ provider:'service', availability, generation:availability === 'ready' },
    }))
    await page.goto('/')
    await checkHome(page, isMobile, label)
    if (isMobile) await page.getByRole('button', { name:'打开菜单' }).click()
    availability = 'ready'
    await page.getByTitle('重新检查生成服务').click()
    await expect(page.getByTitle('重新检查生成服务')).toHaveText('API · 已连接')
    if (isMobile) await page.getByRole('button', { name:'关闭菜单' }).click()
    await checkHome(page, isMobile, '已连接')
  })
}

test('旧路由未返回提供方时重新打开首页，断网重试后恢复 API 计费说明', async ({ page, isMobile }) => {
  let state = 'legacy'
  await page.route('**/api/health', route => state === 'offline' ? route.abort('failed') : route.fulfill({
    json:state === 'legacy' ? { generation:false } : { provider:'service', generation:true, availability:'ready' },
  }))
  await page.goto('/')
  await checkHome(page, isMobile, '未连接', false)
  await page.reload()
  await checkHome(page, isMobile, '未连接', false)
  state = 'ready'
  await page.reload()
  await checkHome(page, isMobile, '已连接')
  state = 'offline'
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await checkHome(page, isMobile, '连接中断')
  state = 'ready'
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await checkHome(page, isMobile, '已连接')
})
