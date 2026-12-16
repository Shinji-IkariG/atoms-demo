import type { Workspace } from '../../shared/contracts.ts'
import { compose, expect, test } from './session.ts'

const login = 'Codex 登录不可用，请在服务器上检查授权后重试。'
const limit = 'Codex 当前用量已受限，请稍后重试。'
const business = '请补充登录页面的 401 和 429 用量限制说明。'

for (const [provider, reason, notes, expected] of [
  ['service', '401', login, /联系部署者.*重试/],
  ['service', '429', limit, /用量已受限.*稍后重试.*联系部署者/],
  ['local', '401', login, login],
  ['local', '429', limit, limit],
  [undefined, '401', login, '生成服务授权不可用，请稍后重试。'],
  ['service', '业务错误', business, business],
] as const) {
  test(`${provider} 构建失败 ${reason} 提示与单次重试`, async ({ page }) => {
    await page.goto('/')
    await compose(page).fill('错误测试')
    await page.getByRole('button', { name:'开始构建' }).click()
    const retry = page.getByRole('button', { name:'重新发送', exact:true })
    await expect(retry).toBeVisible()

    // Replay a persisted failure using the bridge's normalized error messages.
    await page.route('**/api/health', route => route.fulfill({
      json:{ generation:true, provider, availability:'ready' },
    }))
    let failedId = ''
    await page.route('**/api/projects/*/workspace', async route => {
      const response = await route.fetch()
      const json: Workspace = await response.json()
      const first = json.jobs[0]!
      failedId = first.id
      first.notes = notes
      await route.fulfill({ response, json })
    })
    const attempts: string[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/jobs')) {
        attempts.push(request.postDataJSON().retryOf)
      }
    })
    await page.reload()
    const issue = page.locator('.job-issue p').first()
    await expect(issue).toHaveText(expected)
    if (provider !== 'local') await expect(issue).not.toContainText(/Codex|服务器/)
    await expect(retry).toBeInViewport()
    await retry.click()
    await expect(page.locator('.job-issue')).toHaveCount(2)
    expect(attempts).toEqual([failedId])
  })
}
