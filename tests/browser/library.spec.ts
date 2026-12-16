import { randomUUID } from 'node:crypto'
import { compose, expect, test } from './session.ts'

test('草稿、计划确认和生成进度在项目卡片自动更新', async ({ page }) => {
  test.setTimeout(30000)
  await page.goto('/')
  await compose(page).fill('列表回归')
  await page.getByRole('button', { name: '创建草稿' }).click()
  await expect(page.getByLabel('需求描述')).toHaveValue('列表回归')
  const path = new URL(page.url()).pathname
  await page.goto('/projects')
  const card = page.locator('.card .caption')
  await expect(card).toContainText('未构建草稿')

  // Capture the real running snapshot before the short fixture finishes.
  const jobs = '/api' + path + '/jobs'
  const plan = await page.request.post(jobs, { data: {
    id: randomUUID(), kind: 'plan', instruction: '列表回归', baseId: null,
  } })
  expect(plan.ok()).toBe(true)
  const snapshot = await page.request.get('/api/projects')
  await page.route('**/api/projects', route => route.fulfill({ response: snapshot }), { times: 1 })
  await page.reload()
  await expect(card).toContainText('整理计划中')
  await page.getByLabel('搜索项目').fill('列表')
  await page.getByTitle('收藏项目').click()
  await expect(card).toContainText('待确认计划', { timeout: 7000 })
  await expect(page.getByLabel('搜索项目')).toHaveValue('列表')
  await expect(page.getByTitle('取消收藏')).toBeVisible()
  await page.locator('.card a').click()
  const started = page.waitForResponse(r => r.url().endsWith(jobs) && r.status() === 202)
  await page.getByRole('button', { name: '确认构建' }).click()
  await started
  const building = await page.request.get('/api/projects')
  await page.route('**/api/projects', route => route.fulfill({ response: building }), { times: 1 })
  await page.goto('/projects')
  await expect(card).toContainText('正在生成')
  await expect(card).toContainText('当前 v1', { timeout: 7000 })
  await expect(card).not.toContainText('正在生成')
})

test('停止、失败和恢复旧版本均保留当前版本号', async ({ page }) => {
  test.setTimeout(30000)
  await page.goto('/projects')
  await expect(page.getByText('还没有项目', { exact: true })).toBeVisible()
  const id = randomUUID()
  const project = '/api/projects/' + id
  async function post(url: string, data: object) {
    const response = await page.request.post(url, { data })
    expect(response.ok()).toBe(true)
  }
  await post('/api/projects', { id, prompt: '恢复测试' })
  async function build(baseId: string | null, instruction: string, status = 'complete') {
    const job = randomUUID()
    await post(project + '/jobs', { id: job, kind: 'build', instruction, baseId })
    await expect.poll(async () => (await (await page.request.get(project + '/jobs/' + job)).json()).status).toBe(status)
    return job
  }
  const first = await build(null, '第一版')
  const second = await build(first, '第二版')
  const running = await build(second, '停止测试', 'running')
  await page.reload()
  const card = page.locator('.card .caption')
  await expect(card).toContainText('当前 v2 · 正在生成')
  let polls = 0
  page.on('request', req => {
    if (req.url().endsWith('/api/projects')) polls++
  })
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
  })
  await post(project + '/jobs/' + running + '/stop', {})
  // Stay hidden for longer than one refresh interval.
  await page.waitForTimeout(3000)
  expect(polls).toBe(0)
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'hidden')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(card).toContainText('当前 v2 · 上次已停止', { timeout: 7000 })
  await build(second, '错误测试', 'failed')
  await page.reload()
  await expect(card).toContainText('当前 v2 · 上次失败')
  await post(project + '/versions/' + first + '/restore', { baseId: second })
  await page.reload()
  await expect(card).toContainText('当前 v1')
  await page.getByTitle('收藏项目').click()
  await expect(page.getByTitle('取消收藏')).toBeVisible()
  await expect(card).toContainText('当前 v1')
  expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
