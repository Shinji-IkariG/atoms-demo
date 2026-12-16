import type { Page } from '@playwright/test'
import { compose, expect, test } from './session.ts'

const id = '11111111-1111-4111-8111-111111111111'
const url = '/projects/' + id
const project = { id, title:'清单', prompt:'记录物品', revision:1, activeId:'b', activeNumber:2, createdAt:1, updatedAt:2 }
const brief = { goal:'整理物品', steps:['填写名称'], storage:'本地记录', limits:['不支持同步'], checks:['新增物品','删除物品'], questions:[] }
const versions = ['b','a'].map((id,i) => ({ id, number:2-i, notes:'完成', createdAt:2-i, verification:null,
  files:{ html:'<h1>清单</h1>', js:'', css:'' }, scenario:null, previousScenario:null }))
const jobs = ['a','b'].map((id,i) => ({ id, baseId:i ? 'a' : null, status:'complete', kind:'build',
  instruction:'记录', notes:'完成', createdAt:i+1, events:[], blueprint:{ ...brief, goal:i ? 'W'.repeat(180) : '旧目标' } }))
const workspace = { project, jobs, versions, active:versions[0], data:{ revision:0, values:{} } }

test.beforeEach(async ({ page }) => {
  await page.route('**/versions/*/verification', route =>
    route.fulfill({ json:{ ...route.request().postDataJSON(), at:Date.now() } }))
})

test('理清需求仅切换模式，版本目标与人工验收独立保存', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:780 })
  let posts = 0
  await page.route('**/api/projects', route => {
    if (route.request().method() === 'POST') posts++
    return route.fulfill({ json:{ projects:[] } })
  })
  await page.goto('/')
  await compose(page).fill('记录物品')
  await expect(page.getByLabel('开始构建')).toBeVisible()
  await page.getByText('帮我理清需求').click()
  await expect(page.getByLabel('生成计划')).toBeVisible()
  await expect(compose(page)).toHaveValue('记录物品')
  expect(posts).toBe(0)
  await page.route('**/workspace', route => route.fulfill({ json:workspace }))
  await page.route('**/versions/a', route => route.fulfill({ json:versions[1] }))
  await page.goto(url)
  const open = page.getByRole('button', { name:'目标', exact:true })
  const check = page.getByRole('checkbox', { name:'新增物品' })
  expect(await page.locator('.stage-nav').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await open.click()
  await expect(page.getByText('不支持同步')).toBeVisible()
  expect(await page.locator('.intent-view,.stage-nav').evaluateAll(nodes => nodes.every(n => n.scrollWidth <= n.clientWidth))).toBe(true)
  await check.check()
  await page.reload()
  await open.click()
  await expect(check).toBeChecked()
  await page.getByLabel('版本历史', { exact:true }).click()
  await page.locator('.history-entry').filter({ hasText:'版本 1' }).click()
  await open.click()
  await expect(page.getByText('旧目标')).toBeVisible()
  await expect(check).not.toBeChecked()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

async function pauseBuild(page:Page) {
  const job = { ...jobs[1], id:'c', baseId:'b', selection:'#original', blueprint:{
    ...brief, questions:[{ question:'范围', choices:['全部','部分'] }],
  } }
  let finished = false
  await page.route('**/workspace', route => route.fulfill({ json:{ ...workspace,
    jobs:[...jobs, finished ? job : { ...job, status:'running', blueprint:null }] } }))
  let complete!: () => void
  const ready = new Promise<void>(resolve => { complete = resolve })
  await page.route('**/events', async route => {
    await ready
    finished = true
    return route.fulfill({ contentType:'text/event-stream', body:'data: ' + JSON.stringify(job) + '\n\n' })
  })
  return complete
}

test('构建暂停时保持对话，当前目标仍来自原版本', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:780 })
  let posts = 0
  page.on('request', req => { if (req.method() === 'POST') posts++ })
  await page.route('**/api/projects', route => route.fulfill({ json:{ projects:[{ ...project,
    latestStatus:'complete', latestKind:'build', latestNeedsInput:true, latestBaseId:'b' }] } }))
  await page.goto('/projects')
  await expect(page.getByText('待确认计划')).toBeVisible()
  const complete = await pauseBuild(page)
  await page.goto(url)
  const input = page.getByLabel('继续描述需求')
  await input.fill('保留补充')
  await input.blur()
  complete()
  await expect(page.locator('.job-live')).toHaveCount(0)
  await expect(input).toBeVisible()
  await expect(input).toHaveValue('')
  const bring = page.getByRole('button', { name:'带入草稿' })
  await expect(bring).toBeVisible()
  await bring.click()
  await expect(input).toHaveValue('保留补充')
  await page.reload()
  await expect(input).toBeVisible()
  await expect(input).toHaveValue('保留补充')
  await expect(bring).toBeVisible()
  if (isMobile) await page.getByRole('button', { name:'工作区', exact:true }).click()
  await page.getByRole('button', { name:'目标', exact:true }).click()
  await expect(page.getByText('W'.repeat(180))).toBeVisible()
  expect(posts).toBe(0)
})

test('工作区收到追问时保留预览，恢复计划前需移除新选择', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:780 })
  await page.route('**/api/projects', route => route.fulfill({ json:{ projects:[project] } }))
  const complete = await pauseBuild(page)
  await page.goto(url)
  const chat = page.getByRole('button', { name:'对话', exact:true })
  const stage = page.getByRole('button', { name:'工作区', exact:true })
  const pick = page.getByTitle('点选元素', { exact:true })
  const title = page.frameLocator('iframe[title="应用预览"]').locator('h1')
  if (isMobile) await stage.click()
  await expect(title).toHaveText('清单')
  complete()
  await expect(page.locator('.plan-card')).toContainText('#original')
  await expect(title).toBeVisible()
  await expect(pick).toBeDisabled()
  if (isMobile) {
    await expect(chat).toContainText('待确认')
    await expect(chat).toHaveAccessibleDescription('待确认')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await chat.click()
  }
  await page.getByText('放弃计划').click()
  if (isMobile) {
    await expect(chat).not.toContainText('待确认')
    await stage.click()
  }
  await pick.click()
  await title.click()
  const restore = page.getByText('恢复计划和补充')
  await expect(restore).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('#original')
  await expect(page.locator('.selection-chip')).toContainText('h1')
  await page.getByLabel('移除所选元素').click()
  await restore.click()
  await expect(page.locator('.plan-card')).toContainText('#original')
  if (isMobile) await stage.click()
  await expect(pick).toBeDisabled()
})
