import type { Page } from '@playwright/test'
import { compose, expect, test } from './session.ts'

const button = (page: Page, name:string) => page.getByRole('button', { name, exact:true })
const input = (page: Page) => page.getByLabel('继续描述需求')
const next = (page: Page) => button(page, '编辑待发送需求')
async function start(page: Page, prompt = '停止测试') {
  await page.goto('/')
  await compose(page).fill(prompt)
  await button(page, '开始构建').click()
  await expect(button(page, '停止')).toBeVisible()
  await expect(page.getByText('本次参考　项目需求', { exact:true })).toBeVisible()
}

test('暂存并编辑下一条，刷新、停止与接收后仍保留独立的同文草稿', async ({page}) => {
  const ids: string[] = []
  page.on('request', req => {
    if (req.method() === 'POST' && req.url().endsWith('/jobs')) ids.push(req.postDataJSON().id)
  })
  await start(page)
  await input(page).fill('改进列表')
  await input(page).press('Control+Enter')
  await expect(next(page)).toHaveText('改进列表')
  await next(page).click()
  await page.getByLabel('待发送内容').fill('追加筛选')
  await button(page, '保存修改').click()
  await input(page).fill('追加筛选')
  await page.reload()
  await expect(next(page)).toHaveText('追加筛选')
  await expect(input(page)).toHaveValue('追加筛选')
  await button(page, '停止').click()
  const queued = button(page, '作为首版发送')
  await expect(queued).toBeEnabled()
  expect(ids).toHaveLength(1)
  await queued.click()
  await expect(next(page)).toHaveCount(0)
  await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页')
  await page.reload()
  if (await page.locator('.mobile-modes').isVisible()) await button(page, '对话').click()
  await expect(input(page)).toHaveValue('追加筛选')
  await expect(next(page)).toHaveCount(0)
  expect(new Set(ids).size).toBe(2)
})

test('完成时不打断输入，待发送经确认后才基于新版本执行，响应丢失可重试', async ({page}) => {
  let calls = 0
  let base = ''
  await page.route('**/projects/*/jobs', async route => {
    calls++
    if (calls === 1) return route.continue()
    base = route.request().postDataJSON().baseId
    await route.fetch()
    await route.abort()
  })
  await start(page, '等待补充')
  await input(page).fill('第二条')
  await button(page, '加入待发送').click()
  await input(page).fill('第三条')
  const queued = button(page, '基于 v1 发送')
  await expect(queued).toBeEnabled({ timeout:7500 })
  await expect(input(page)).toBeFocused()
  await expect(input(page)).toHaveValue('第三条')
  expect(calls).toBe(1)
  const path = new URL(page.url()).pathname
  const ws = async () => (await page.request.get('/api' + path + '/workspace')).json()
  const first = (await ws()).active.id
  await queued.click()
  await expect(next(page)).toHaveCount(0)
  await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('新版')
  expect((await ws()).jobs).toHaveLength(2)
  expect(base).toBe(first)
  expect(calls).toBe(2)
  if (await page.locator('.mobile-modes').isVisible()) await button(page, '对话').click()
  await expect(input(page)).toHaveValue('第三条')
})

test('320 像素下引用不覆盖草稿，暂存移除和存储异常均不重发', async ({page}) => {
  await page.setViewportSize({width:320,height:620})
  await start(page)
  await input(page).fill('保留原文')
  const quote = button(page,'引用需求')
  await quote.click()
  await quote.click()
  await expect(input(page)).toHaveValue('保留原文\n\n停止测试')
  await button(page,'加入待发送').click()
  await expect(next(page)).toBeVisible()
  await expect(page.locator('.studio')).toHaveJSProperty('scrollWidth',320)
  await page.getByTitle('移除待发送需求').click()
  await input(page).fill('保留失败内容')
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('draft:staged-')) throw new Error('storage unavailable')
      return original.call(this, key, value)
    }
  })
  await button(page,'加入待发送').click()
  await expect(page.getByRole('alert')).toContainText('原文已保留')
  await expect(input(page)).toHaveValue('保留失败内容')
  await button(page, '停止').click()
  await expect(button(page, '重新发送')).toBeVisible()
})

test('创建项目和请求生成分开反馈',async ({page}) => {
  const save = Promise.withResolvers<void>()
  const go = Promise.withResolvers<void>()
  const jobs:string[] = []
  await page.route('**/api/projects',async route => {
    if (route.request().method() === 'POST') await save.promise
    await route.continue()
  })
  await page.route('**/projects/*/jobs',async route => {
    jobs.push(route.request().postDataJSON().kind)
    await go.promise
    await route.continue()
  })
  await page.goto('/')
  await compose(page).fill('输入测试')
  await button(page,'开始构建').click()
  try {
    await expect(page.getByRole('status')).toHaveText('正在保存项目…')
    expect(jobs).toHaveLength(0)
    save.resolve()
    await expect(page.getByRole('status')).toHaveText('项目已保存，正在启动构建…')
  } finally {
    save.resolve()
    go.resolve()
  }
  await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页')
  expect(jobs).toEqual(['build'])
})
