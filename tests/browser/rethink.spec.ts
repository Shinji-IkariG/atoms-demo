import type { Page } from '@playwright/test'
import type { CreateProject, StartJob, Workspace } from '../../shared/contracts.ts'
import { compose, expect, previewPainted, test } from './session.ts'

const button = (p:Page, name:string) => p.getByRole('button', { name, exact:true })
const frame = (p:Page) => p.frameLocator('iframe[title="应用预览"]')
const field = (p:Page) => frame(p).getByLabel('待保存')
const newDialog = (p:Page) => p.getByRole('dialog', { name:'按需求新建' })
const review = (p:Page) => p.getByRole('dialog', { name:'确认初步方案' })
const original = '单篇文章整理工具'
const draft = '保留原项目草稿'
const newPrompt = '改成按品牌管理文章、视频脚本和排期的工作台'
async function chat(p:Page) {
  if (await p.locator('.mobile-modes').isVisible()) await button(p,'对话').click()
}
async function begin(p:Page, approve = false) {
  await p.goto('/')
  await compose(p).fill(original)
  await button(p,approve ? '先看方案' : '开始构建').click()
  if (approve) {
    await review(p).getByLabel('方案反馈').fill('保留原稿标题')
    await button(p,'批准并构建').click()
  }
  await expect(frame(p).locator('h1')).toHaveText('测试页')
  await expect(p.locator('.frame-loading')).toBeHidden()
  return new URL(p.url()).pathname
}
function watch(p:Page) {
  const projects:CreateProject[] = []
  const jobs:{ path:string, body:StartJob }[] = []
  p.context().on('request', r => {
    if (r.method() !== 'POST') return
    const path = new URL(r.url()).pathname
    if (path === '/api/projects') projects.push(r.postDataJSON())
    if (path.endsWith('/jobs')) jobs.push({ path, body:r.postDataJSON() })
  })
  return { projects, jobs }
}
async function snapshot(p:Page, path:string):Promise<Workspace> {
  return (await p.request.get('/api' + path + '/workspace')).json()
}

test('从当前版本按需求新建，分开编辑来源并重新批准，不动原版、应用记录和未提交输入', async ({page,isMobile}) => {
  if (isMobile) await page.setViewportSize({ width:320,height:680 })
  const path = await begin(page,true)
  await field(page).fill('原有文章')
  const save = frame(page).getByRole('button', { name:'保存' })
  if (isMobile) await save.tap()
  else await save.click()
  await expect(page.getByText('数据已保存')).toBeVisible()
  await field(page).fill('尚未保存的输入')
  await chat(page)
  await page.getByLabel('继续描述需求').fill(draft)
  const before = await snapshot(page,path)
  const { projects, jobs } = watch(page)
  const dialog = newDialog(page)
  const text = dialog.getByLabel('新项目需求')
  await button(page,'按需求新建').click()
  await expect(dialog).toContainText('不带原项目的代码和数据')
  await expect(text).toHaveValue(original)
  await text.fill(newPrompt)
  await button(page,'v1 已批准方案').click()
  await expect(text).toHaveValue(before.jobs.at(-1)!.plan!)
  await expect(text).toHaveValue(/保留原稿标题/)
  await text.fill('从方案改写')
  await button(page,'已保存需求').click()
  await expect(text).toHaveValue(newPrompt)
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect([projects.length,jobs.length]).toEqual([0,0])
  await button(page,'先看方案').click()
  const open = dialog.getByRole('link', { name:'打开新项目' })
  await expect(dialog.getByRole('status')).toContainText('已在新项目中请求方案')
  const [other] = await Promise.all([page.context().waitForEvent('page'),open.click()])
  await expect(review(other).getByLabel('方案反馈')).toBeVisible()
  const destination = new URL(other.url()).pathname
  expect(destination).not.toEqual(path)
  const target = await snapshot(other,destination)
  expect(projects).toEqual([{ id:target.project.id, prompt:newPrompt }])
  expect(jobs).toEqual([{ path:'/api' + destination + '/jobs', body:{
    id:target.jobs[0]!.id, kind:'plan', instruction:newPrompt, baseId:null, revision:target.project.revision,
  } }])
  expect(target).toMatchObject({ versions:[], active:null, data:{ revision:0,values:{} } })
  await review(other).getByLabel('方案反馈').fill('不同品牌分开保存')
  await button(other,'批准并构建').click()
  await expect(frame(other).locator('h1')).toHaveText('测试页')
  expect(jobs).toHaveLength(2)
  expect(jobs[1]?.body).toMatchObject({
    kind:'build', baseId:null, proposalId:target.jobs[0]!.id, plan:expect.stringContaining('不同品牌分开保存'),
  })
  await expect(frame(other).locator('output')).toHaveText('')
  await other.close()
  await page.bringToFront()
  await button(page,'关闭新建窗口').click()
  await expect(page.getByLabel('继续描述需求')).toHaveValue(draft)
  if (isMobile) await button(page,'工作区').click()
  await expect(field(page)).toHaveValue('尚未保存的输入')
  await expect(frame(page).locator('output')).toHaveText('原有文章')
  const after = await snapshot(page,path)
  expect(after).toMatchObject({ project:before.project, jobs:before.jobs, data:before.data })
  expect(after.versions.map(v => v.id)).toEqual(before.versions.map(v => v.id))
})

test('同一版本点卡片及历史保留未提交输入，跨版本和刷新仍切换预览', async ({page}) => {
  await begin(page)
  const loads:string[] = []
  page.on('request', r => { if (r.url().endsWith('/workspace')) loads.push(r.url()) })
  await field(page).fill('保留输入')
  await chat(page)
  await page.locator('.version-card.active').click()
  await expect(field(page)).toBeVisible()
  await expect(field(page)).toHaveValue('保留输入')
  await button(page,'版本历史').click()
  await page.locator('.history-entry[aria-current=true]').click()
  await expect(page.getByRole('dialog', { name:'查看历史版本' })).toBeHidden()
  await expect(field(page)).toHaveValue('保留输入')
  expect(loads).toHaveLength(0)
  await page.getByTitle('刷新预览').click()
  await expect(field(page)).toHaveValue('')
  await chat(page)
  await previewPainted(page)
  await page.getByLabel('继续描述需求').fill('修改标题')
  await button(page,'发送').click()
  await expect(frame(page).locator('h1')).toHaveText('新版')
  await button(page,'版本历史').click()
  await page.locator('.history-entry').filter({ hasText:'版本 1' }).click()
  await expect(frame(page).locator('h1')).toHaveText('测试页')
  await button(page,'返回当前').click()
  await expect(frame(page).locator('h1')).toHaveText('新版')
})

for (const lost of ['新建项目','方案请求']) {
  test('首页按需求新建保留草稿，' + lost + '结果丢失后重试只产生一个项目和一个方案', async ({page}) => {
    await begin(page)
    await page.goto('/')
    await compose(page).fill(draft)
    const { projects, jobs } = watch(page)
    const dialog = newDialog(page)
    await button(page,'按需求新建').click()
    await expect(dialog.getByLabel('新项目需求')).toHaveValue(original)
    await dialog.getByLabel('新项目需求').fill('取消新建')
    await button(page,'取消').click()
    await expect(compose(page)).toHaveValue(draft)
    expect([projects.length,jobs.length]).toEqual([0,0])
    if (lost === '新建项目') {
      await page.route('**/api/projects', async route => {
        expect((await route.fetch()).status()).toBe(201)
        await route.abort()
      }, { times:1 })
    } else {
      await page.route('**/api/projects/*/jobs', async route => {
        expect((await route.fetch()).status()).toBe(202)
        await route.abort()
      }, { times:1 })
      await page.route('**/api/projects/*/workspace', route => route.abort(), { times:1 })
    }
    await button(page,'按需求新建').click()
    await dialog.getByLabel('新项目需求').fill(newPrompt)
    await dialog.getByRole('button', { name:'先看方案' }).dblclick()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await page.reload()
    await expect(compose(page)).toHaveValue(draft)
    await button(page,'按需求新建').click()
    await expect(dialog.getByLabel('新项目需求')).toHaveValue(newPrompt)
    await expect(dialog.getByLabel('新项目需求')).not.toBeEditable()
    await button(page,'重试原请求').click()
    await expect(dialog.getByRole('status')).toContainText(/已在新项目中请求方案|未重复发送/)
    const href = await dialog.getByRole('link', { name:'打开新项目' }).getAttribute('href')
    const target = await snapshot(page,href!)
    expect(target.jobs).toHaveLength(1)
    expect(target.jobs[0]).toMatchObject({ kind:'plan',instruction:newPrompt,baseId:null })
    expect(new Set(projects.map(p => p.id))).toEqual(new Set([target.project.id]))
    expect(jobs).toHaveLength(1)
    await button(page,'关闭新建窗口').click()
    await expect(compose(page)).toHaveValue(draft)
    await expect(page.getByRole('link', { name:/^打开项目/ })).toHaveCount(2)
  })
}

test('项目库中生成服务未就绪或无法暂存请求时保留编辑文字，不创建项目', async ({page,isMobile}) => {
  await begin(page)
  if (isMobile) await page.setViewportSize({ width:320,height:640 })
  await page.goto('/projects')
  const { projects, jobs } = watch(page)
  await button(page,'按需求新建').click()
  const dialog = newDialog(page)
  const text = dialog.getByLabel('新项目需求')
  await text.fill(newPrompt)
  await page.route('**/api/health', route => route.fulfill({ json:{
    provider:'disabled', availability:'disabled', generation:false,
  } }), { times:1 })
  await button(page,'先看方案').click()
  await expect(dialog.getByRole('alert')).toContainText('尚未创建新项目')
  await expect(text).toHaveValue(newPrompt)
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function(key,value) {
      if (key.startsWith('draft:rethink-')) throw new Error('Storage full')
      write.call(this,key,value)
    }
  })
  await button(page,'先看方案').click()
  await expect(dialog.getByRole('alert')).toContainText('尚未发送')
  await expect(text).toBeEditable()
  await expect(text).toHaveValue(newPrompt)
  expect([projects.length,jobs.length]).toEqual([0,0])
})
