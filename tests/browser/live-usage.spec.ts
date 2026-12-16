import { expect, test } from './session.ts'

test('如何使用只展示本版说明，切换历史与独立预览时按权限提示', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:640 })
  const id = '11111111-1111-4111-8111-111111111111'
  const project = { id, title:'摘要', prompt:'整理', revision:2, activeId:'b', activeNumber:2, createdAt:1, updatedAt:2 }
  const versions = ['b','a'].map((id,i) => ({ id, number:2-i, contentAI:true, notes:'完成', createdAt:2-i,
    verification:null, files:{ html:'<input>', js:'', css:'' }, scenario:null, previousScenario:null }))
  const blueprint = { goal:'整理', steps:['填写笔记'], storage:'本地记录', limits:[], checks:['保存'], questions:[],
    architecture:{ audience:'学生', modules:['编辑器'], flow:'提交笔记', recovery:'保留原文',
      ai:{ purpose:'提炼重点', input:'W'.repeat(160), output:'三行摘要' } } }
  const jobs = ['a','b'].map((id,i) => ({ id, baseId:i ? 'a' : null, status:'complete', kind:'build',
    instruction:'整理', notes:'完成', createdAt:i+1, events:[], blueprint:i ? blueprint : null }))
  let contentEnabled = true
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs, versions, active:versions[0], data:{ revision:0, values:{} }, contentEnabled,
  } }))
  await page.route('**/versions/a', route => route.fulfill({ json:versions[1] }))
  await page.route('**/versions/*/verification', route =>
    route.fulfill({ json:{ ...route.request().postDataJSON(), at:Date.now() } }))
  await page.goto('/projects/' + id)
  const trigger = page.getByRole('button', { name:'如何使用' })
  const guide = page.getByRole('dialog', { name:'如何使用' })
  expect(await page.locator('.stage-nav').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  const input = page.frameLocator('.frame-root iframe').locator('input')
  await input.fill('草稿')
  await trigger.click()
  for (const line of ['填写笔记','本地记录','单独确认',blueprint.architecture.ai.input,'保留原文']) {
    await expect(guide).toContainText(line)
  }
  expect(await guide.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(input).toHaveValue('草稿')
  await page.getByLabel('版本历史', { exact:true }).click()
  const previous = page.locator('.history-entry').filter({ hasText:'版本 1' })
  const [notice] = await Promise.all([
    page.waitForEvent('dialog').then(async prompt => {
      const details = [prompt.type(), prompt.message()]
      await prompt.accept()
      return details
    }),
    isMobile ? previous.tap() : previous.click(),
  ])
  expect(notice[0]).toBe('confirm')
  expect(notice[1]).toContain('放弃输入并切换版本')
  await trigger.click()
  await expect(guide).toContainText('历史版本只读')
  await expect(guide).not.toContainText('填写笔记')
  contentEnabled = false
  await page.goto('/projects/' + id + '/preview')
  await trigger.click()
  await expect(guide).toContainText('工作区未开启')
  await page.getByRole('button', { name:'关闭使用说明' }).click()
  await expect(guide).toBeHidden()
})
