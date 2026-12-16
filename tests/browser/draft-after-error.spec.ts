import { compose, expect, test } from './session.ts'

test('追改断线重试后丢响应且任务失败，刷新可找回原文并逐条确认剩余意见', async ({ page, isMobile }) => {
  test.setTimeout(30000)
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  const rows = button('编辑待发送需求')
  const draft = page.getByLabel('继续描述需求')
  const first = button('基于 v1 发送第 1 条')
  const requests:{ id:string, instruction:string }[] = []
  page.on('request', req => {
    if (req.method() === 'POST' && req.url().endsWith('/jobs')) requests.push(req.postDataJSON())
  })
  const reload = async () => {
    await page.reload()
    if (isMobile) await button('对话').click()
    await expect(draft).toBeVisible()
  }
  await page.goto('/')
  await compose(page).fill('等待补充')
  await button('开始构建').click()
  const queue = ['错误测试', '增加筛选', '显示总数']
  for (const opinion of queue) {
    await draft.fill(opinion)
    await button('加入待发送').click()
  }
  await draft.fill('另存的想法')
  await expect(first).toBeEnabled({ timeout:8000 })
  const jobs = '**/projects/*/jobs'
  await page.route(jobs, route => route.abort(), { times:1 })
  const reconciled = page.waitForResponse('**/workspace')
  await first.click()
  await reconciled
  await expect(first).toBeEnabled()
  await reload()
  await expect(rows).toHaveText(queue)
  await expect(draft).toHaveValue('另存的想法')
  expect(requests).toHaveLength(2)

  await page.route(jobs, async route => {
    expect((await route.fetch()).ok()).toBe(true)
    await route.abort()
  }, { times:1 })
  await first.click()
  await expect(button('重新发送')).toBeVisible()
  expect(requests[2]!.id).toBe(requests[1]!.id)
  await expect(rows).toHaveText(queue.slice(1))
  await page.getByTitle('上移', { exact:true }).last().click()
  await reload()
  await expect(rows).toHaveText(['显示总数', '增加筛选'])
  await button('引用需求').last().click()
  const recovered = '另存的想法\n\n错误测试'
  await expect(draft).toHaveValue(recovered)
  expect(requests).toHaveLength(3)
  await first.click()
  await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('新版')
  await reload()
  await expect(button('基于 v2 发送')).toBeEnabled()
  await expect(rows).toHaveText(['增加筛选'])
  await expect(draft).toHaveValue(recovered)
  expect(requests.map(r => r.instruction)).toEqual(['等待补充', '错误测试', '错误测试', '显示总数'])
  const workspace = await page.request.get('/api' + new URL(page.url()).pathname + '/workspace')
  expect((await workspace.json()).jobs).toMatchObject([
    { status:'complete' },
    { status:'failed', id:requests[1]!.id, instruction:'错误测试' },
    { status:'complete', id:requests[3]!.id, instruction:'显示总数' },
  ])
})
