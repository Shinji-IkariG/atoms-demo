import { expect, test } from './session.ts'

test('复核只展示最新初步方向，断线保留上次状态，最终方案替换预览', async ({ page, isMobile }) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const prompt = '做一个阅读清单，能按进度分类，记录读书笔记。'
  const project = { id, title:'阅读清单', prompt, revision:1, activeId:null, createdAt:1, updatedAt:2 }
  const createdAt = Date.now() - 32000
  const preview = { goal:'集中管理想读、在读和已读的书，随时回顾阅读笔记。', modules:['书目与分类','阅读进度','笔记回顾'] }
  const design = { stage:'generating', phase:'design', at:createdAt }
  const events: (typeof design & { planPreview?: typeof preview })[] = [design]
  const running = { id:'a', projectId:id, kind:'plan', status:'running', instruction:prompt, notes:'', baseId:null, createdAt, events }
  const final = { ...running, status:'complete', notes:'阅读清单方案', blueprint:{
    goal:'管理阅读清单', steps:['添加书目'], checks:['能添加书目'], storage:'本地', limits:[], questions:[],
  } }
  let job = running
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  await page.route('**/projects/*/jobs/*', route => route.fulfill({ json:job }))
  const stream = page.waitForRequest('**/events')
  const disconnect = Promise.withResolvers<void>()
  await page.route('**/events', async route => {
    await disconnect.promise
    await route.fulfill({ contentType:'text/event-stream', body:': end\n\n' })
  }, { times:1 })
  await page.goto('/projects/' + id)
  await stream
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('online')))
  const panel = page.getByRole('region', { name:'方案进度' })
  const direction = panel.getByRole('region', { name:'初步方向' })
  await expect(panel.getByRole('status')).toHaveText('正在复核业务流程')
  await expect(direction).toHaveCount(0)
  events.push({ ...design, phase:'discovery', planPreview:preview })
  await refresh()
  await expect(panel.getByRole('status')).toHaveText('正在梳理需求')
  await expect(direction).toHaveCount(0)
  events.push({ ...design, planPreview:preview })
  await refresh()
  await expect(direction).toContainText(preview.goal)
  await expect(direction).toContainText('暂不能批准。无需再次发送')
  await expect(direction.getByRole('listitem')).toHaveText(preview.modules)
  await expect(panel.getByText(prompt)).toBeVisible()
  await expect(panel.getByRole('timer')).toBeVisible()
  await expect(page.getByRole('button', { name:'批准并构建' })).toHaveCount(0)
  await expect(direction).toBeInViewport({ ratio:0.25 })

  if (isMobile) await page.setViewportSize({ width:320, height:640 })
  const long = { goal:'<b>阅读</b>' + 'A'.repeat(165), modules:Array.from({ length:7 }, (_, i) => i + '书'.repeat(138)) }
  events.push({ ...design, planPreview:long })
  await refresh()
  await expect(direction).toContainText(long.goal)
  await expect(direction.locator('b')).toHaveCount(0)
  const summary = direction.locator('summary')
  await expect(direction.getByRole('listitem')).toHaveCount(0)
  await summary.click()
  await expect(direction.getByRole('listitem')).toHaveText(long.modules)
  await direction.getByRole('listitem').last().scrollIntoViewIfNeeded()
  expect(await page.locator('.review-scroll').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await summary.click()
  await expect(direction.getByRole('listitem')).toHaveCount(0)
  disconnect.resolve()
  await expect(panel.getByRole('status')).toContainText('正在重新连接')
  await expect(direction).toContainText(long.goal)
  events.push({ ...design, stage:'checking', planPreview:preview })
  await refresh()
  await expect(panel.getByRole('status')).toHaveText('正在检查方案')
  await expect(direction).toHaveCount(0)
  job = final
  await refresh()
  await expect(panel).toHaveCount(0)
  await expect(page.getByRole('button', { name:'批准并构建' })).toBeEnabled()
})
