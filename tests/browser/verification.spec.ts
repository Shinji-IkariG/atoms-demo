import type { Page } from '@playwright/test'
import { compose, expect, test } from './session.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact:true })
const row = (page: Page, name: string) => page.locator('.result-row').filter({ hasText:name })
const devices = ['桌面 1024 × 720', '手机 360 × 780']
const previous = '沿用上一版步骤'
const mismatch = '第 3 步实际结果与预期不符'

async function panel(page: Page, name: '工作区' | '对话') {
  if (await page.locator('.mobile-modes').isVisible()) await button(page, name).click()
}

async function build(page: Page, prompt: string) {
  await page.goto('/')
  await compose(page).fill(prompt)
  await button(page, '开始构建').click()
  const app = page.frameLocator('iframe[title="应用预览"]')
  await expect(app.locator('h1')).toHaveText('测试页')
  return app
}

async function checks(page: Page, version: number) {
  await panel(page, '工作区')
  await button(page, '检查').click()
  await expect(page.getByRole('heading', { name:'版本 ' + version + ' 的检查记录' })).toBeVisible()
  await expect(button(page, '重新检查')).toBeEnabled()
}

async function passed(page: Page) {
  for (const device of devices) {
    await expect(row(page, device).locator('summary')).toHaveText('输入并保存文字 · 3 步通过')
    await expect(row(page, device).getByText('观察到应用试写数据')).toBeVisible()
  }
}

test('桌面和手机副本试写隔离，复测记录和用户数据刷新后保留', async ({ page }) => {
  const writes: string[] = []
  page.on('request', request => {
    if (request.method() === 'PUT' && request.url().endsWith('/data')) writes.push(request.postData()!)
  })
  const app = await build(page, '保存测试')
  await checks(page, 1)
  await passed(page)
  expect(writes).toHaveLength(0)
  await button(page, '预览').click()
  await app.getByLabel('待保存').fill('用户记录')
  await app.getByRole('button', { name:'保存' }).click()
  await expect(page.getByText('数据已保存')).toBeVisible()
  await checks(page, 1)
  const saved = page.waitForResponse('**/versions/*/verification')
  await button(page, '重新检查').click()
  const report = await (await saved).json()
  expect(report.runId).toBeTruthy()
  await expect(button(page, '重新检查')).toBeEnabled()
  const loaded = page.waitForResponse('**/projects/*/workspace')
  await page.reload()
  expect((await (await loaded).json()).active.verification).toEqual(report)
  await expect(app.locator('output')).toHaveText('用户记录')
  await checks(page, 1)
  await passed(page)
  expect(writes).toHaveLength(1)
})

test('第三步提醒只追加一次修复草稿，手动发送后分别展示新旧步骤和恢复版本的报告', async ({ page }) => {
  const app = await build(page, '断言失败')
  await checks(page, 1)
  for (const device of devices) await expect(row(page, device)).toContainText(mismatch)
  const jobs: string[] = []
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/jobs')) jobs.push(request.url())
  })
  await panel(page, '对话')
  const reply = page.getByLabel('继续描述需求')
  await reply.fill('保留原草稿')
  const suggest = button(page, '整理修复建议')
  await panel(page, '工作区')
  await suggest.click()
  await expect(reply).toHaveValue(/^保留原草稿[\s\S]+请修复 v1[\s\S]+第 3 步实际结果与预期不符/)
  const draft = await reply.inputValue()
  expect(draft).toContain('预期结果是否在最后一次操作前已出现')
  expect(draft).toContain('移除检查步骤中无关的末尾跳转或验证该操作带来的实际变化')
  expect(draft).toContain('保留已保存的记录，不要放宽断言')
  await checks(page, 1)
  await suggest.click()
  await expect(reply).toHaveValue(draft)
  expect(jobs).toHaveLength(0)
  await button(page, '发送').click()
  await expect(app.locator('h1')).toHaveText('新版')
  expect(jobs).toHaveLength(1)
  await checks(page, 2)
  await passed(page)
  await expect(row(page, previous)).toContainText(mismatch)

  await button(page, '版本历史').click()
  await page.getByRole('dialog').getByText('版本 1', { exact:true }).click()
  await expect(button(page, '恢复此版')).toBeVisible()
  await checks(page, 1)
  await expect(suggest).toBeDisabled()
  await button(page, '恢复此版').click()
  await button(page, '确认恢复').click()
  await expect(button(page, '恢复此版')).toBeHidden()
  await checks(page, 1)
  await expect(suggest).toBeEnabled()
  for (const device of devices) await expect(row(page, device)).toContainText(mismatch)
  await expect(row(page, previous)).toHaveCount(0)
})

test('静态测试仅确认页面可见，交互未测', async ({ page }) => {
  await build(page, '静态测试')
  await panel(page, '对话')
  await page.getByRole('button', { name:/页面可见 · 交互未测/ }).click()
  for (const device of devices) {
    await expect(row(page, device)).toContainText('页面可见，未发现横向溢出')
    await expect(row(page, device)).toContainText('没有可执行的交互步骤')
  }
})

test('回看历史时对话与预览的检查入口都打开指定版本', async ({ page }) => {
  const app = await build(page, '保存文字')
  await panel(page, '工作区')
  const first = button(page, '打开 v1 检查记录')
  await expect(first).toContainText('试试「输入并保存文字」')
  await first.click()
  await passed(page)
  await panel(page, '对话')
  await page.getByLabel('继续描述需求').fill('断言失败')
  await button(page, '发送').click()
  await expect(app.locator('h1')).toHaveText('新版')
  await panel(page, '工作区')
  await expect(button(page,'打开 v2 检查记录')).toContainText(mismatch)
  await button(page, '版本历史').click()
  await page.getByRole('dialog').getByText('版本 1', { exact:true }).click()
  await expect(button(page, '恢复此版')).toBeVisible()
  await first.click()
  await expect(page.getByRole('heading', { name:'版本 1 的检查记录' })).toBeVisible()
  await passed(page)
  await panel(page, '对话')
  await page.getByRole('button', { name:/查看 v2 检查记录/ }).click()
  await expect(page.getByRole('heading', { name:'版本 2 的检查记录' })).toBeVisible()
  await expect(button(page, '恢复此版')).toBeHidden()
  await expect(row(page, devices[0]!)).toContainText(mismatch)
  await button(page,'预览').click()
  await page.getByTitle('收起检查提示').click()
  await expect(button(page, '打开 v2 检查记录')).toHaveCount(0)
  await expect(app.locator('h1')).toHaveText('新版')
})

test('试写副本重开读到记录，报告不传文字，用户项目和数据库保持原值', async ({page}) => {
  const writes: string[] = []
  const reports: string[] = []
  page.on('request', req => {
    if (req.method() !== 'PUT') return
    if (req.url().endsWith('/data')) writes.push(req.postData()!)
    if (req.url().endsWith('/verification')) reports.push(req.postData()!)
  })
  const app = await build(page,'重开保存')
  await checks(page,1)
  await expect(row(page, '重开验证')).toContainText('新副本读取并显示了试写记录')
  await expect(page.locator('iframe[aria-hidden="true"]')).toHaveCount(0)
  expect(writes).toHaveLength(0)
  await button(page,'预览').click()
  await expect(app.locator('output')).toBeEmpty()
  await app.getByLabel('待保存').fill('用户自己的记录')
  await app.getByRole('button', { name:'保存' }).click()
  await expect(page.getByText('数据已保存')).toBeVisible()
  await checks(page,1)
  const done = page.waitForResponse('**/versions/*/verification')
  await button(page,'重新检查').click()
  const verification = await (await done).json()
  expect(verification.reopen).toBe('ok')
  for (const input of reports) {
    expect(input).not.toMatch(/T[a-f0-9]{6}|用户自己的记录|试写副本|answer|values/)
  }
  expect(writes).toHaveLength(1)
  const stored = await (await page.request.get('/api' + new URL(page.url()).pathname + '/workspace')).json()
  expect(stored.data).toEqual({revision:1, values:{answer:'用户自己的记录'}})
  await page.reload()
  await expect(app.locator('output')).toHaveText('用户自己的记录')
  await checks(page,1)
  await expect(row(page,'重开验证')).toContainText('新副本读取并显示了试写记录')
  expect(reports).toHaveLength(2)
})

for (const [prompt,why] of [
  ['重开未保存','保存的数据里却没有找到试写记录'],
  ['重开不读','未观察到应用读取试写记录'],
  ['重开不显示','指定位置未显示试写文字'],
  ['重开闪现','指定位置未显示试写文字'],
] as const) {
  test(prompt + '时界面交互仍通过，重开问题可放入修复建议', async ({page}) => {
    await build(page,prompt)
    await panel(page,'工作区')
    await expect(button(page,'打开 v1 检查记录')).toContainText('重开检查有提醒')
    await button(page,'打开 v1 检查记录').click()
    await passed(page)
    await expect(row(page,'重开验证')).toContainText(why)
    await button(page,'整理修复建议').click()
    await expect(page.getByLabel('继续描述需求')).toHaveValue(new RegExp(why))
    await expect(page.getByLabel('继续描述需求')).not.toHaveValue(/最后一次操作前/)
  })
}

test('重开检查允许防抖保存与异步读取', async ({page}) => {
  await build(page,'重开延迟')
  await checks(page,1)
  await expect(row(page,'重开验证')).toContainText('新副本读取并显示了试写记录')
})
test('随机文字未满足输入要求时，提示手动核验且不误报功能错误', async ({page}) => {
  await build(page,'重开限制')
  await checks(page,1)
  await passed(page)
  await expect(row(page,'重开验证')).toContainText('未完成重开验证')
  await expect(button(page,'整理修复建议')).toHaveCount(0)
})
