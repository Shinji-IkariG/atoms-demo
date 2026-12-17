import { compose, expect, test } from './session.ts'

test('离线填写，繁忙时重试，恢复后只提交一次方案', async ({ page }) => {
  let probes = 0
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const jobs: string[] = []
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/jobs')) jobs.push(request.postDataJSON().kind)
  })
  await page.route('**/api/health', async route => {
    const n = ++probes
    if (n === 1) return route.abort('failed')
    if (n === 2) await gate
    await route.fulfill({ json:{ provider:'local', availability:n === 2 ? 'busy' : 'ready', generation:n > 2 } })
  })
  await page.goto('/')
  const plan = page.getByRole('button', { name:'先看方案', exact:true })
  const retry = page.getByRole('button', { name:'重新检查', exact:true })
  await expect(page.locator('.connection-warning')).toContainText('连接中断')
  await compose(page).fill('每日便签')
  await expect(plan).toBeDisabled()
  await expect(retry).toBeInViewport()
  await retry.click()
  await expect(page.getByRole('button', { name:'检查中…' })).toBeDisabled()
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('online'))
  })
  release()
  await expect(page.locator('.connection-warning')).toContainText('任务已满')
  await expect(page.getByRole('button', { name:/存为草稿/ })).toBeEnabled()
  await expect(plan).toBeDisabled()
  await retry.click()
  await expect(plan).toBeEnabled()
  await expect(retry).toHaveCount(0)
  await expect(compose(page)).toHaveValue('每日便签')
  expect(probes).toBe(3)
  expect(jobs).toEqual([])
  await plan.click()
  await expect(page.getByRole('dialog', { name:'确认初步方案' })).toBeVisible()
  expect(jobs).toEqual(['plan'])
})

test('浏览器离线后联网自动检查，未启用时可存草稿', async ({ page, context }) => {
  let probes = 0
  await page.route('**/api/health', route => {
    const ready = ++probes === 1
    return route.fulfill({ json:{ provider:ready ? 'local' : 'disabled', generation:ready, availability:ready ? 'ready' : 'disabled' } })
  })
  await page.goto('/')
  await compose(page).fill('书单')
  const plan = page.getByRole('button', { name:'先看方案', exact:true })
  const draft = page.getByRole('button', { name:/存为草稿/ })
  await expect(plan).toBeEnabled()
  await context.setOffline(true)
  await expect(page.locator('.connection-warning')).toContainText('浏览器已离线')
  await expect(plan).toBeDisabled()
  await expect(draft).toBeDisabled()
  await context.setOffline(false)
  await expect(page.locator('.connection-warning')).toContainText('未启用')
  await expect(page.locator('.connection-recovery')).toHaveCount(0)
  await expect(plan).toBeDisabled()
  expect(probes).toBe(2)
  await draft.click()
  await expect(page.getByLabel('需求描述')).toHaveValue('书单')
})

test('浏览器报告离线时可手动重试，失败暂停，工作区可达后允许保存', async ({ page, context }) => {
  const session = await context.newCDPSession(page)
  await session.send('Network.enable')
  await session.send('Network.overrideNetworkState', {
    offline:true, latency:0, downloadThroughput:-1, uploadThroughput:-1,
  })
  let probes = 0
  await page.route('**/api/health', route => ++probes === 1 ? route.abort('failed') : route.continue())
  await page.goto('/')
  await compose(page).fill('清单')
  const draft = page.locator('.as-draft')
  const retry = page.getByRole('button', { name:'重新检查', exact:true })
  await expect(page.locator('.connection-warning')).toContainText('浏览器已离线')
  await expect(draft).toBeDisabled()
  await retry.click()
  await expect.poll(() => probes).toBe(1)
  await expect(retry).toBeEnabled()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(draft).toBeDisabled()
  await retry.click()
  await expect(draft).toBeEnabled()
  expect(probes).toBe(2)
  expect(await page.evaluate(() => navigator.onLine)).toBe(false)
  await draft.click()
  await expect(page.getByLabel('需求描述')).toHaveValue('清单')
})

test('检查期间反复断网重连只补查一次，忽略断网前的结果', async ({ page }) => {
  let probes = 0
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/health', async route => {
    const n = ++probes
    if (n === 2) await gate
    await route.fulfill({ json:{ provider:'local', availability:n < 3 ? 'busy' : 'ready', generation:n >= 3 } })
  })
  await page.goto('/')
  await compose(page).fill('书单')
  await page.getByRole('button', { name:'重新检查', exact:true }).click()
  await expect.poll(() => probes).toBe(2)
  await page.evaluate(() => {
    for (const event of ['offline', 'online', 'offline', 'online']) window.dispatchEvent(new Event(event))
  })
  release()
  await expect(page.getByRole('button', { name:'先看方案', exact:true })).toBeEnabled()
  expect(probes).toBe(3)
})
