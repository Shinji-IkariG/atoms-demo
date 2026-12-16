import { randomUUID } from 'node:crypto'
import { compose, expect, test } from './session.ts'

test('拟定约 50 秒后关闭页面，同一浏览器重开项目可继续查看并返回对话', async ({ page, context, isMobile }) => {
  const instruction = '整理阅读清单'
  await page.goto('/')
  await compose(page).fill(instruction)
  await page.getByRole('button', { name:'创建草稿' }).click()
  await expect(page.getByLabel('需求描述')).toHaveValue(instruction)
  const url = page.url()
  const projectId = new URL(url).pathname.split('/').pop()
  const createdAt = Date.now() - 50000
  const job = { id:randomUUID(), projectId, kind:'plan', status:'running', instruction,
    notes:'', baseId:null, blueprint:null, createdAt,
    events:[{ stage:'generating', phase:'discovery', at:createdAt }] }
  await context.route('**/workspace', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json:{ ...await response.json(), jobs:[job] } })
  })
  await context.route('**/projects/*/jobs/*', route => route.fulfill({ json:job }))
  const streams: string[] = []
  await context.route('**/events', route => {
    streams.push(new URL(route.request().url()).pathname)
  })
  await page.reload()
  const stream = '/api/projects/' + projectId + '/jobs/' + job.id + '/events'
  await expect.poll(() => streams).toEqual([stream])
  await page.close()

  const reopened = await context.newPage()
  if (isMobile) await reopened.setViewportSize({ width:320, height:640 })
  await reopened.clock.setFixedTime(createdAt + 50000)
  await reopened.goto(url)
  const panel = reopened.getByRole('region', { name:'方案进度' })
  await expect(panel.getByRole('status')).toHaveText('正在梳理需求')
  await expect(panel.getByRole('timer')).toHaveText('已用 50 秒')
  await expect(panel.getByText(/可以关闭页面.*同一浏览器.*重新打开项目/)).toBeInViewport({ ratio:1 })
  const back = reopened.getByRole('button', { name:'先看对话' })
  await expect(back).toBeInViewport({ ratio:1 })
  await back.click()
  await expect(panel).toBeHidden()
  await reopened.getByRole('button', { name:'查看拟定进度' }).click()
  await expect(panel.getByRole('status')).toBeInViewport()
  await expect.poll(() => streams).toEqual([stream, stream])
})
