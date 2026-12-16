import { randomUUID } from 'node:crypto'
import { compose, expect, test } from './session.ts'

for (const kind of ['plan', 'build']) {
  test('事件流静默时自动同步待确认任务 ' + kind, async ({ page }) => {
    await page.goto('/')
    await compose(page).fill('测试计划')
    await page.getByRole('button', { name:'创建草稿' }).click()
    await expect(page.getByLabel('需求描述')).toBeVisible()

    await page.addInitScript(() => {
      Object.defineProperty(window, 'EventSource', { value:class {
        static OPEN = 1
        readyState = 1
        close() { this.readyState = 2 }
      } })
    })
    const job = {
      id:randomUUID(), kind, instruction:'调整列表', baseId:null, selection:null,
      status:'running', createdAt:Date.now(), events:[], plan:null, notes:'', blueprint:null,
    }
    const result = {
      ...job, status:'complete', notes:'调整方案',
      blueprint:{
        goal:'调整列表顺序', steps:['排序'], storage:'本地', limits:[], checks:['可排序'],
        questions:kind === 'build' ? [{ question:'排序方式', choices:['时间','名称'] }] : [],
      },
    }
    let polls = 0
    let reloads = 0
    let starts = 0
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/jobs')) starts++
    })
    await page.route('**/api/projects/*/workspace', async route => {
      const response = await route.fetch()
      const json = await response.json()
      json.jobs = [reloads++ === 0 ? job : result]
      await route.fulfill({ response, json })
    })
    await page.route('**/api/projects/*/jobs/' + job.id, async route => {
      await route.fulfill({ json:++polls === 1 ? job : result })
    })
    await page.reload()
    await expect.poll(() => polls, { timeout:6000 }).toBe(1)
    if (kind === 'build') {
      await page.evaluate(() => {
        window.dispatchEvent(new Event('online'))
        window.dispatchEvent(new Event('focus'))
      })
    }
    await expect(page.getByLabel('编辑计划')).toHaveValue(/调整列表顺序/, { timeout:6000 })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    expect({ polls, reloads, starts }).toEqual({ polls:2, reloads:2, starts:0 })
  })
}
