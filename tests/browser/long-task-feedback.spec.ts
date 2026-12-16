import { randomUUID } from 'node:crypto'
import { expect, test } from './session.ts'

for (const kind of ['plan', 'build']) {
  test(kind + ' 长任务断线后以新快照恢复进度', async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width:320, height:780 })
    const now = Date.now()
    const project = { id:randomUUID(), title:'清单', prompt:'整理清单', revision:1,
      activeId:null, createdAt:now-200000, updatedAt:now }
    const plan = kind === 'plan'
    const job = { id:randomUUID(), projectId:project.id, kind, status:'running',
      instruction:project.prompt, notes:'', baseId:null, createdAt:now-190000, blueprint:null,
      events:[{ stage:'generating', phase:plan ? 'design' : 'compose', at:now-180000 }] }
    await page.route('**/workspace', route => route.fulfill({ json:{
      project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
    } }))
    const disconnect = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    let connections = 0
    await page.route('**/projects/*/jobs/*', async route => {
      await resume.promise
      await route.fulfill({ json:job })
    })
    await page.route('**/events', async route => {
      if (++connections === 1) {
        await disconnect.promise
        await route.fulfill({ contentType:'text/event-stream', body:'retry: 300\n\n' })
      } else {
        await resume.promise
        const next = { ...job, events:[...job.events, { stage:'checking', at:Date.now() }] }
        await route.fulfill({ contentType:'text/event-stream', body:'retry: 30000\ndata: ' + JSON.stringify(next) + '\n\n' })
      }
    })
    await page.goto('/projects/' + project.id)
    if (!plan && isMobile) await page.locator('.mobile-modes').getByText('工作区').click()
    const panel = page.getByRole('region', { name:plan ? '方案进度' : '首版构建进度' })
    await expect(panel.getByRole('timer')).toHaveText(/已用 3 分 \d+ 秒/)
    await expect(panel).toContainText('同一浏览器的 Cookie')
    await expect(panel.getByRole('status')).toHaveText(plan ? '正在复核业务流程' : '正在实现应用')
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    const current = panel.locator('[aria-current="step"]')
    if (!plan) await expect(current).toHaveText('正在编写应用')
    disconnect.resolve()
    const surface = plan ? page.getByRole('dialog') : panel
    await expect(surface).toContainText('正在重新连接')
    await expect(current).toHaveCount(0)
    resume.resolve()
    await expect(panel.getByRole('status')).toContainText(plan ? '正在检查方案' : '正在检查生成结果')
    expect(connections).toBe(2)
    // The finite SSE response closes again. A successful poll clears the warning
    // without replacing the longer event history with the older snapshot.
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(surface).not.toContainText('正在重新连接')
    await expect(panel.getByRole('status')).toHaveText(plan ? '正在检查方案' : '正在检查生成结果')
    await expect(current).toHaveCount(0)
  })
}
