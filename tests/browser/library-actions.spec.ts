import type { Locator, Page } from '@playwright/test'
import { compose, expect, test } from './session.ts'

const frame = (page:Page) => page.frameLocator('iframe[title="应用预览"]')
const projects = (page:Page) => page.getByRole('region', { name:'项目列表' })
const back = (page:Page) => page.getByRole('link', { name:'项目', exact:true }).click()

test('首页与项目库从当前版本打开独立预览，原页可带着收藏和搜索继续创作', async ({ page, isMobile }) => {
  test.setTimeout(30000)
  if (isMobile) await page.setViewportSize({ width:320, height:640 })
  const activate = (item:Locator) => isMobile ? item.tap() : item.click()
  await page.goto('/')
  await compose(page).fill('保留每次输入的测试便签')
  await page.getByLabel('开始构建').click()
  await expect(frame(page).getByRole('heading')).toHaveText('测试页')
  const path = new URL(page.url()).pathname
  const details:string[] = []
  page.on('request', r => {
    if (r.url().includes('/api' + path + '/')) details.push(r.url())
  })
  await page.goto('/')
  const recent = page.getByRole('region', { name:'最近项目' })
  await expect(recent).toContainText('当前 v1')
  await expect(recent).toContainText('继续创作')
  await expect(page.locator('iframe')).toHaveCount(0)
  await compose(page).fill('新的独立想法')
  const popup = page.waitForEvent('popup')
  await activate(recent.getByRole('link', { name:/^预览应用/ }))
  const preview = await popup
  await expect(preview).toHaveURL(path + '/preview')
  await expect(preview.locator('main.standalone')).toBeVisible()
  await frame(preview).getByLabel('待保存').fill('从项目卡打开')
  const saved = preview.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith(path + '/data'))
  await frame(preview).getByRole('button', { name:'保存' }).click()
  expect((await saved).ok()).toBe(true)
  await preview.close()
  await expect(compose(page)).toHaveValue('新的独立想法')
  await page.getByRole('link', { name:'查看全部', exact:true }).click()
  const library = projects(page)
  const search = library.getByLabel('搜索项目')
  await search.fill('便签')
  await activate(library.getByTitle('收藏项目'))
  await expect(library.getByTitle('取消收藏')).toBeVisible()
  await activate(library.getByRole('button', { name:'已收藏' }))
  await expect(library.getByRole('link', { name:/^预览应用/ })).toHaveAttribute('href',path+'/preview')
  await activate(library.getByRole('button', { name:'按需求新建' }))
  const dialog = page.getByRole('dialog', { name:'按需求新建' })
  await expect(dialog.getByLabel('新项目需求')).toHaveValue('保留每次输入的测试便签')
  await dialog.getByRole('button', { name:'取消' }).click()
  expect(details).toEqual([])
  await activate(library.getByText('继续创作', { exact:true }))
  await expect(page).toHaveURL(path)
  await expect(frame(page).locator('output')).toHaveText('从项目卡打开')
  await back(page)
  await expect(page).toHaveURL('/projects?favorites=1')
  await expect(search).toHaveValue('便签')
})

test('草稿和待确认计划分别回到需求和方案，不提供不存在的预览', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:390, height:844 })
  await page.goto('/')
  await compose(page).fill('需要先看方案的便签')
  await page.getByRole('button', { name:'先看方案', exact:true }).click()
  const review = page.getByRole('dialog', { name:'确认初步方案' })
  await expect(review.getByLabel('方案反馈')).toBeVisible({ timeout:8000 })
  await review.getByRole('button', { name:'稍后' }).click()
  const plan = page.url()
  await page.goto('/')
  await compose(page).fill('先保存草稿')
  await page.getByRole('button', { name:'创建草稿' }).click()
  await expect(page.getByLabel('需求描述')).toHaveValue('先保存草稿')
  await back(page)
  const library = projects(page)
  await expect(library.getByRole('listitem')).toHaveCount(2)
  await expect(library.getByRole('link', { name:/^预览应用/ })).toHaveCount(0)
  await library.getByText('编辑草稿', { exact:true }).click()
  await expect(page.getByLabel('需求描述')).toHaveValue('先保存草稿')
  await back(page)
  await library.getByText('查看方案', { exact:true }).click()
  await expect(page).toHaveURL(plan)
  await expect(review.getByRole('button', { name:'批准并构建' })).toBeEnabled()
})

test('长项目名、追改失败和恢复旧版本保留真实入口，列表不预读工作区', async ({ page, isMobile }) => {
  const count = 6
  const id = '11111111-1111-4111-8111-11111111111'
  const records = Array.from({ length:count }, (_, i) => ({
    id:id+i, title:i % 2 ? 'W'.repeat(60) : '测试长标题'.repeat(12), prompt:'X'.repeat(5990)+i,
    favorite:i === 0, revision:1, createdAt:1, updatedAt:1,
    activeId:i === 5 ? null : 'current', activeNumber:i === 5 ? null : 153,
    latestKind:i === 1 ? 'plan' : 'build', latestStatus:i === 0 ? 'failed' : i === 4 ? 'running' : 'complete',
    latestNeedsInput:i === 2 || i === 5, latestBaseId:i === 1 ? 'past' : i === 5 ? null : 'current',
  }))
  const detail:string[] = []
  page.on('request', req => {
    if (new URL(req.url()).pathname.startsWith('/api/projects/')) detail.push(req.url())
  })
  await page.route('**/api/projects', route => route.fulfill({ json:{ projects:records } }))
  await page.goto('/projects')
  const library = projects(page)
  const cards = library.getByRole('listitem')
  await expect(cards).toHaveCount(count)
  await expect(cards.nth(0)).toContainText('当前 v153 · 上次失败')
  await expect(cards.nth(1)).toContainText('继续创作')
  await expect(cards.nth(1)).not.toContainText('待确认计划')
  await expect(cards.nth(2)).toContainText('查看方案')
  await expect(cards.nth(4)).toContainText('查看进度')
  await expect(cards.nth(5)).toContainText('待确认计划')
  await expect(library.getByRole('link', { name:/^预览应用/ })).toHaveCount(5)
  await expect(page.locator('iframe')).toHaveCount(0)
  for (const width of isMobile ? [390,320] : [1440,1051,860,768]) {
    await page.setViewportSize({ width, height:780 })
    const fits = await cards.evaluateAll(list => document.documentElement.scrollWidth <= innerWidth &&
      list.every(card => {
        const action = card.querySelector('.project-action')!.getBoundingClientRect()
        const extra = card.querySelector('.project-tools')?.getBoundingClientRect()
        return card.scrollWidth <= card.clientWidth && (!extra || action.right < extra.left)
      }))
    expect(fits).toBe(true)
  }
  await library.getByRole('button', { name:'已收藏' }).click()
  await library.getByLabel('搜索项目').fill('X3')
  await expect(library.getByText('没有匹配的项目')).toBeVisible()
  await library.getByRole('button', { name:'查看全部' }).click()
  await expect(cards).toHaveCount(1)
  await expect(library.getByLabel('搜索项目')).toHaveValue('X3')
  expect(detail).toEqual([])
})
