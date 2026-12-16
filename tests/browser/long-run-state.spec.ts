import { randomUUID } from 'node:crypto'
import { expect, test } from './session.ts'

test('首版构建刷新后延续计时，区分修正前后检查并可停止', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:680 })
  const start = Date.now()
  const project = { id:randomUUID(), title:'清单', prompt:'整理清单', revision:1,
    activeId:null, createdAt:start, updatedAt:start }
  const events: { stage:string, phase?:string, at:number }[] = ['discovery', 'design', 'compose', 'review'].map((phase, i) =>
    ({ stage:'generating', phase, at:start + i * 10000 }))
  const job = { id:randomUUID(), projectId:project.id, kind:'build', status:'running',
    instruction:project.prompt, notes:'', baseId:null, createdAt:start, blueprint:null, events }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  await page.route('**/events', () => {})
  await page.route('**/jobs/' + job.id, route => route.fulfill({ json:job }))
  await page.route('**/jobs/' + job.id + '/stop', route => {
    events.push({ stage:'stopped', at:start + 744000 })
    job.status = 'stopped'
    job.notes = '已停止本次构建'
    project.revision++
    return route.fulfill({ json:job })
  })

  const panel = page.getByRole('region', { name:'首版构建进度' })
  const current = panel.locator('[aria-current="step"]')
  const modes = page.locator('.mobile-modes')
  await page.clock.setFixedTime(start + 59000)
  await page.goto('/projects/' + project.id)
  if (isMobile) await modes.getByText('工作区').click()
  await expect(panel.getByRole('timer')).toHaveText('已用 59 秒')
  await expect(current).toHaveText('正在检查应用')
  await expect(panel).toContainText('重新打开项目')

  events.push({ stage:'generating', phase:'repair', at:start + 60000 })
  await page.clock.setFixedTime(start + 62000)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(current).toHaveText('正在修正问题')
  await expect(panel.getByRole('timer')).toHaveText('已用 1 分 2 秒')

  events.push({ stage:'generating', phase:'review', at:start + 180000 })
  await page.clock.setFixedTime(start + 742000)
  await page.reload()
  if (isMobile) await modes.getByText('工作区').click()
  await expect(panel.getByRole('timer')).toHaveText('已用 12 分 22 秒')
  await expect(current).toBeInViewport()
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(panel).not.toContainText(/%|预计/)
  await expect(current).toHaveText('正在检查应用（修正后）')

  events.push({ stage:'checking', at:start + 743000 })
  await page.clock.setFixedTime(start + 744000)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(panel.getByRole('status')).toHaveText('正在检查生成结果')
  await expect(current).toHaveCount(0)

  if (isMobile) await modes.getByText('对话').click()
  await page.getByRole('button', { name:'停止', exact:true }).click()
  await expect(page.getByText('已停止本次构建', { exact:true })).toBeVisible()
  await expect(panel).toHaveCount(0)
})
