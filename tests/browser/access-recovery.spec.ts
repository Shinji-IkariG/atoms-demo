import { expect, test } from '@playwright/test'

test('过期登录不会一直加载，验证后重试不会丢掉首页输入或代为提交', async ({ page }) => {
  const clientErrors: string[] = []
  const writes: string[] = []
  page.on('pageerror', e => clientErrors.push(e.message))
  page.on('request', r => { if (r.method() === 'POST') writes.push(r.url()) })
  let expired = true
  await page.route('**/api/projects', route => expired
    ? route.fulfill({status:401, json:{error:'SESSION_EXPIRED'}})
    : route.continue())
  await page.goto('/')
  const prompt = page.getByRole('textbox', {name:'描述你的想法'})
  await prompt.fill('画一个浇水时间表')
  const alert = page.getByRole('alert').filter({hasText:'重新验证'})
  await expect(alert).toBeVisible({timeout:4000})
  const verify = alert.getByRole('link', {name:/验证/})
  await expect(verify).toHaveAttribute('target','_blank')
  await expect(verify).toHaveAttribute('href','/')
  await expect(alert).not.toContainText('SESSION_EXPIRED')
  expired = false
  await alert.getByRole('button',{name:'重试'}).click()
  await expect(alert).toHaveCount(0)
  await expect(page.getByRole('button',{name:'创建草稿'})).toBeEnabled()
  await expect(prompt).toHaveValue('画一个浇水时间表')
  expect(writes).toEqual([])
  expect(clientErrors).toEqual([])
})

test('访问被拒和异常网关响应可恢复，保留服务端原有的有效提示', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  const routePath = '/projects/19ad125b-d800-4cba-bdeb-caf24d4f685a'
  const outcomes = [
    {status:403, contentType:'text/html',body:'<h1>private gateway detail</h1>'},
    {status:502, contentType:'application/json',body:'{"error":"private upstream detail"}'},
    {status:401, contentType:'application/json',body:JSON.stringify({code:'SESSION_REQUIRED',message:'请允许本站使用 Cookie。'})},
  ]
  await page.route('**/workspace', route => route.fulfill(outcomes.shift()!))
  await page.goto(routePath)
  const status = page.getByRole('alert')
  const retry = status.getByRole('button',{name:'重试'})
  await expect(status).toContainText('暂时无法访问',{timeout:4000})
  await expect(status).not.toContainText('private')
  await expect(status.getByRole('link',{name:/验证/})).toHaveCount(0)
  await retry.click()
  await expect(status).toContainText('暂时连不上')
  await expect(status).not.toContainText('private')
  await retry.click()
  await expect(status).toContainText('请允许本站使用 Cookie。')
  expect(errors).toEqual([])
})

test('填好需求后验证失效，返回原页只检查连接，不自动重发', async ({page}) => {
  const errors: string[] = []
  const writes: string[] = []
  let expired = false
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', req => { if (req.method() === 'POST') writes.push(req.url()) })
  await page.route('**/api/health', route => expired
    ? route.fulfill({status:401,json:{error:'SESSION_EXPIRED'}})
    : route.continue())
  await page.goto('/')
  const prompt = page.getByRole('textbox', {name:'描述你的想法'})
  const plan = page.getByRole('button', {name:'先看方案', exact:true})
  await prompt.fill('整理露营用品')
  await expect(plan).toBeEnabled()
  expired = true
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  const alert = page.getByRole('alert').filter({hasText:'重新验证'})
  await expect(alert).toBeVisible()
  await expect(plan).toBeDisabled()
  await expect(page.getByRole('button',{name:'创建草稿'})).toBeDisabled()
  expired = false
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(plan).toBeEnabled()
  await expect(alert).toHaveCount(0)
  await expect(prompt).toHaveValue('整理露营用品')
  expect(writes).toEqual([])
  expect(errors).toEqual([])
})
