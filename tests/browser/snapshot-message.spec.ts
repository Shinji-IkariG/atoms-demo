import { randomUUID } from 'node:crypto'
import { compose, expect, test } from './session.ts'

test('数据面板说明快照与导出、备份的区别', async ({ page }) => {
  await page.goto('/')
  await compose(page).fill('创建表单')
  await page.getByRole('button', { name:'开始构建' }).click()
  const input = page.frameLocator('iframe[title="应用预览"]').getByLabel('待保存')
  await input.fill('保留草稿')
  await page.getByRole('button', { name:'数据', exact:true }).click()
  const panel = page.locator('.data-panel')
  await expect(panel).toContainText('当前页面的数据快照')
  await expect(panel).toContainText('导出 JSON 和恢复前备份都会读取服务端最新已保存的数据')
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await Promise.all([page.waitForEvent('download'), panel.getByText('导出 JSON', { exact:true }).click()])
  await page.getByRole('button', { name:'预览', exact:true }).click()
  await expect(input).toHaveValue('保留草稿')
})

test('方案断线时标明上次状态，同步后恢复实时标题', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:780 })
  const now = Date.now()
  const project = { id:randomUUID(), title:'清单', prompt:'整理清单', revision:1,
    activeId:null, createdAt:now, updatedAt:now }
  const job = { id:randomUUID(), projectId:project.id, kind:'plan', status:'running',
    instruction:project.prompt, notes:'', baseId:null, createdAt:now, blueprint:null,
    events:[{ stage:'generating', phase:'design', at:now }] }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  const disconnect = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  await page.route('**/events', async route => {
    await disconnect.promise
    await route.fulfill({ contentType:'text/event-stream', body:'retry: 30000\n\n' })
  })
  await page.route('**/projects/*/jobs/*', async route => {
    await resume.promise
    await route.fulfill({ json:job })
  })
  await page.goto('/projects/' + project.id)
  const panel = page.getByRole('region', { name:'方案进度' })
  const status = panel.getByRole('status')
  await expect(status).toHaveText('正在复核业务流程')
  disconnect.resolve()
  await expect(status).toHaveText('正在重新连接，上次状态为正在复核业务流程')
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  resume.resolve()
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(status).toHaveText('正在复核业务流程')
})
