import { expect, test } from './session.ts'

const id = '11111111-1111-4111-8111-111111111111'
const project = { id, title:'摘要', prompt:'整理笔记', revision:1, activeId:'a', activeNumber:1, createdAt:1, updatedAt:2 }
const active = { id:'a', number:1, contentAI:true, notes:'完成', createdAt:2, verification:null,
  files:{ html:'<h1>摘要</h1>', js:'', css:'' }, scenario:null, previousScenario:null }
const architecture = { audience:'学生', modules:['编辑器收集笔记','结果区展示摘要'], flow:'输入后提交',
  ai:{ purpose:'提炼重点', input:'W'.repeat(160), output:'三行摘要' }, recovery:'保留原文' }
const blueprint = { architecture, goal:'整理', steps:['填写'], storage:'本地', checks:['保存'], limits:[], questions:[] }
const job = { id:'a', baseId:null, status:'complete', kind:'build', instruction:'整理', notes:'完成', createdAt:1, events:[], blueprint }

test('版本目标列出应用设计，检查区分离线行为与应用内 AI', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:780 })
  await page.route('**/workspace', route => route.fulfill({ json:{ project, jobs:[job], active, versions:[active], data:{ revision:0, values:{} } } }))
  await page.route('**/versions/*/verification', route => route.fulfill({ json:{ ...route.request().postDataJSON(), at:Date.now() } }))
  await page.goto('/projects/' + id)
  await page.getByRole('button', { name:'目标', exact:true }).click()
  const panel = page.getByLabel('版本目标')
  for (const line of [architecture.audience, ...architecture.modules, architecture.flow, ...Object.values(architecture.ai), architecture.recovery]) {
    await expect(panel).toContainText(line)
  }
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.getByRole('button', { name:'检查', exact:true }).click()
  await expect(page.getByText('应用内 AI 未实测')).toBeVisible()
  await expect(page.getByText(/历史预览也不会调用模型。请仅在该版本生效时/)).toBeVisible()
})

test('架构可直接修改，构建与应用内 AI 分开确认', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:568 })
  const plan = { ...job, id:'b', kind:'plan', baseId:'a' }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[job, plan], active, versions:[active], data:{ revision:0, values:{} },
  } }))
  await page.route('**/versions/*/verification', route => route.fulfill({ json:{ ...route.request().postDataJSON(), at:Date.now() } }))
  await page.goto('/projects/' + id)
  const editor = page.getByLabel('编辑计划')
  await expect(editor).toHaveValue(/返回内容 · 三行摘要/)
  await expect(page.locator('.plan-card')).toContainText('分别计入个人 Codex 用量')
  expect(await page.locator('.plan-card').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await editor.fill('仅用本地逻辑')
  await page.reload()
  await expect(editor).toHaveValue('仅用本地逻辑')
})

test('原方案未声明 AI，改写后仍提示逐次授权且只提交最终正文', async ({ page }) => {
  const plan = { ...job, id:'b', kind:'plan', baseId:'a',
    blueprint:{ ...blueprint, architecture:{ ...architecture, ai:null } } }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[job, plan], active, versions:[active], data:{ revision:0, values:{} },
  } }))
  await page.route('**/versions/*/verification', route => route.fulfill({ json:{ ...route.request().postDataJSON(), at:Date.now() } }))
  await page.route('**/projects/*/jobs', route => route.fulfill({ json:{ ...job, ...route.request().postDataJSON() } }))
  await page.goto('/projects/' + id)
  const edited = '保留原文，点击按钮后使用应用内 AI 生成摘要'
  await page.getByLabel('编辑计划').fill(edited)
  await expect(page.locator('.plan-card').getByText('确认构建只授权生成应用。如果成品需要使用应用内 AI，每次使用前都会另行确认。两者分别计入个人 Codex 用量。')).toBeVisible()
  const submitted = page.waitForRequest('**/projects/*/jobs')
  await page.getByRole('button', { name:'确认构建', exact:true }).click()
  expect((await submitted).postDataJSON()).toMatchObject({ kind:'build', baseId:'a', instruction:plan.instruction, plan:edited })
})
