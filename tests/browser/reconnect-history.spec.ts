import { compose, expect, test } from './session.ts'

test('长方案断线重连后刷新仍跟随原任务，保留关键回答和未发送意见', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:680 })
  const instruction = '整理阅读清单'
  await page.goto('/')
  await compose(page).fill(instruction)
  await page.getByRole('button', { name:'创建草稿' }).click()
  await expect(page.getByLabel('需求描述')).toHaveValue(instruction)
  const url = page.url()
  const projectId = new URL(url).pathname.split('/').pop()
  const now = Date.now()
  const job = { id:'', projectId, kind:'plan', instruction, baseId:null, notes:'',
    createdAt:now-125000, status:'running', blueprint:null,
    events:[{ stage:'generating', phase:'design', at:now-120000 }] }
  const blueprint = { goal:'管理阅读清单', steps:['录入书名'], checks:['可以排序'],
    storage:'本地', limits:[], questions:[
      { question:'如何排序？', choices:['按书名','按日期'] },
      { question:'读完后如何处理？', choices:['删除','归档'] },
    ] }
  let complete = false
  const snapshot = () => complete ? { ...job, status:'complete', notes:'阅读方案', blueprint } : job
  const submissions: unknown[] = []
  await page.route('**/projects/*/jobs', route => {
    const body = route.request().postDataJSON()
    submissions.push(body)
    if (!job.id) job.id = body.id
    return route.fulfill({ json:snapshot() })
  })
  await page.route('**/workspace', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json:{ ...await response.json(), jobs:[snapshot()] } })
  })
  const disconnect = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  const streams: string[] = []
  const reconnect = Promise.withResolvers<void>()
  await page.route('**/projects/*/jobs/*', async route => {
    await reconnect.promise
    await route.fulfill({ json:snapshot() })
  })
  await page.route('**/events', async route => {
    streams.push(new URL(route.request().url()).pathname)
    const first = streams.length === 1
    await (first ? disconnect : finish).promise
    await route.fulfill({ contentType:'text/event-stream',
      body:first ? 'retry: 200\n\n' : 'data: ' + JSON.stringify(snapshot()) + '\n\n' })
  })

  await page.getByRole('button', { name:'先看方案', exact:true }).click()
  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  const progress = dialog.getByRole('region', { name:'方案进度' })
  await expect(progress.getByRole('timer')).toContainText('已用 2 分')
  const stream = '/api/projects/' + projectId + '/jobs/' + job.id + '/events'
  await expect.poll(() => streams).toEqual([stream])
  disconnect.resolve()
  await expect(dialog).toContainText('正在重新连接')
  await expect.poll(() => streams).toEqual([stream, stream])
  job.events.push({ stage:'checking', phase:'design', at:Date.now() })
  reconnect.resolve()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(progress.getByRole('status')).toContainText('正在检查方案')
  await expect(dialog).not.toContainText('正在重新连接')

  await page.reload()
  await expect(progress.getByRole('status')).toContainText('正在检查方案')
  await expect.poll(() => streams).toEqual([stream, stream, stream])
  complete = true
  finish.resolve()
  const choice = dialog.getByRole('button', { name:'按日期', exact:true })
  await choice.click()
  const answer = dialog.getByLabel('自定义回答 2')
  const feedback = dialog.getByLabel('方案反馈')
  await answer.fill('移到已读列表')
  await feedback.fill('增加作者搜索')
  await page.reload()
  await expect(page).toHaveURL(url)
  await expect(choice).toHaveAttribute('aria-pressed','true')
  await expect(answer).toHaveValue('移到已读列表')
  await expect(feedback).toHaveValue('增加作者搜索')
  await expect(dialog.getByRole('button', { name:'批准并构建' })).toBeEnabled()
  expect(submissions).toMatchObject([{ id:job.id, kind:'plan', instruction }])
})
