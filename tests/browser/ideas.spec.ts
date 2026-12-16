import { MAX_PROMPT } from '../../shared/limits.ts'
import { compose, expect, test } from './session.ts'

test('交付建议保留草稿，编辑后手动发送，新版本不沿用旧卡', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:780 })
  const instruction = '允许清空已保存的文字'
  const jobs: unknown[] = []
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/jobs')) jobs.push(request.postDataJSON())
  })
  await page.route('**/api/projects/*/workspace', async route => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.active?.number === 1) json.active.suggestions = [
      { label:'添加清空按钮', instruction },
      { label:'W'.repeat(24), instruction:'增加保存成功提示' },
    ]
    await route.fulfill({ response, json })
  })
  await page.goto('/')
  await compose(page).fill('保存测试')
  await page.getByRole('button', { name:'开始构建' }).click()
  await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页')
  const chat = async () => {
    if (isMobile) await page.getByRole('button', { name:'对话', exact:true }).click()
  }
  await chat()
  const ideas = page.getByRole('group', { name:'下一步建议' })
  const idea = ideas.getByText('添加清空按钮')
  const field = page.getByLabel('继续描述需求')
  await expect(idea).toBeVisible()
  expect(await page.locator('.thread').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await field.fill('保留标题')
  await page.getByRole('button', { name:'创作模式，当前为构建' }).click()
  await page.getByRole('button', { name:/^计划/ }).click()
  await expect(ideas).toHaveCount(0)
  await page.getByRole('button', { name:'创作模式，当前为计划' }).click()
  await page.getByRole('button', { name:/^构建/ }).click()
  await expect(idea).toBeVisible()
  await page.getByTitle('选取预览元素').click()
  await page.frameLocator('iframe[title="应用预览"]').locator('h1').click()
  await expect(page.locator('.selection-chip')).toContainText('h1')
  await expect(ideas).toHaveCount(0)
  await page.getByLabel('移除所选元素').click()
  await expect(field).toHaveValue('保留标题')
  const full = '字'.repeat(MAX_PROMPT)
  await field.fill(full)
  await idea.click()
  await expect(field).toHaveValue(full)
  await page.getByLabel('关闭错误').click()
  const existing = '暂不允许清空已保存的文字'
  await field.fill(existing)
  await idea.click()
  await idea.click()
  await expect(field).toBeFocused()
  const draft = existing + '\n\n' + instruction
  await expect(field).toHaveValue(draft)
  expect(jobs).toHaveLength(1)
  const edited = draft + '，清空前确认'
  await field.fill(edited)
  await page.getByRole('button', { name:'发送', exact:true }).click()
  await expect(page.locator('.version-card.active')).toContainText('版本 2')
  await chat()
  await expect(ideas).toHaveCount(0)
  expect(jobs).toHaveLength(2)
  expect(jobs[1]).toMatchObject({ kind:'build', instruction:edited })
  expect(jobs[1]).not.toHaveProperty('selection')
})
