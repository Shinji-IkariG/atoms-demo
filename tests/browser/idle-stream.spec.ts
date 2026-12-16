import { randomUUID } from 'node:crypto'
import { compose, expect, test } from './session.ts'

for (const scenario of ['plan', 'build', 'stale']) {
  const stale = scenario === 'stale'
  const kind = stale ? 'plan' : scenario
  test(stale ? '终态后工作区仍在运行或缺少任务时只重试工作区' : '事件流静默时自动同步待确认任务 ' + kind, async ({ page }) => {
    await page.goto('/')
    await compose(page).fill('测试计划')
    await page.getByRole('button', { name:'创建草稿' }).click()
    await expect(page.getByLabel('需求描述')).toBeVisible()

    await page.addInitScript(() => {
      Object.defineProperty(window, 'EventSource', { value:class {
        static OPEN = 1
        readyState = 1
        onmessage?: (event: MessageEvent) => void
        constructor() {
          window.addEventListener('snapshot', event => this.onmessage?.(event as MessageEvent))
        }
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
      reloads++
      json.jobs = reloads === 1 || (stale && reloads === 2) ? [job] :
        stale && reloads === 3 ? [] : [result]
      await route.fulfill({ response, json })
    })
    await page.route('**/api/projects/*/jobs/' + job.id, async route => {
      await route.fulfill({ json:++polls === 1 ? job : result })
    })
    await page.reload()
    if (stale) {
      await page.waitForFunction(() => {
        window.dispatchEvent(new MessageEvent('snapshot', { data:'{' }))
        return document.querySelector('.reconnecting')
      })
      await page.evaluate(({ result, job }) => {
        for (const snapshot of [result, job, result]) {
          window.dispatchEvent(new MessageEvent('snapshot', { data:JSON.stringify(snapshot) }))
        }
      }, { result, job })
      const initialPolls = polls
      await expect(page.getByLabel('编辑计划')).toHaveValue(/调整列表顺序/, { timeout:8500 })
      expect({ polls, reloads, starts }).toEqual({ polls:initialPolls, reloads:4, starts:0 })
      return
    }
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
