import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { compose, expect, previewPainted, test } from './session.ts'

const frame = (page:Page) => page.frameLocator('iframe[title="应用预览"], iframe[title="应用"]')

async function save(page:Page, posts:string[]) {
  await frame(page).getByLabel('待保存').click()
  const saved = page.waitForResponse(r => r.url().endsWith('/data') && r.request().method() === 'PUT')
  await frame(page).locator('h1').evaluate((_, values) => {
    const store = (window as unknown as { appStore:{ set(key:string, value:string[]):void } }).appStore
    store.set('posts', values)
  }, posts)
  expect((await saved).status()).toBe(200)
}

test('跨页保存后两个入口导出最新数据，断网可重试并保留输入', async ({ page, context, isMobile }) => {
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  await page.goto('/')
  await compose(page).fill('创建表单')
  await button('开始构建').click()
  await expect(frame(page).locator('h1')).toHaveText('测试页')
  if (isMobile) await button('对话').click()
  await page.getByLabel('继续描述需求').fill('更新标题')
  await button('发送').click()
  await expect(frame(page).locator('h1')).toHaveText('新版')
  const posts = ['一','二','三','四']
  await save(page, posts)
  await expect(page.getByText('数据已保存')).toBeVisible()
  const input = frame(page).getByLabel('待保存')
  await input.fill('保留输入')
  const [other] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name:'在新标签页打开当前应用' }).click(),
  ])
  posts.push('五')
  await save(other, posts)
  await page.bringToFront()
  await button('数据').click()
  const downloads:string[] = []
  page.on('download', file => downloads.push(file.suggestedFilename()))
  await page.route('**/api/projects/*/workspace', route => route.abort('failed'), { times:1 })
  await button('导出 JSON').click()
  await expect(page.getByRole('alert').filter({ hasText:'最新数据导出失败' })).toBeVisible()
  expect(downloads).toHaveLength(0)
  async function check(label:string) {
    const [file] = await Promise.all([page.waitForEvent('download'), button(label).click()])
    expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual({ posts })
    await expect(page.getByText(/最新数据导出失败/)).toBeHidden()
  }
  await check('导出 JSON')
  await button('预览').click()
  await expect(input).toHaveValue('保留输入')
  async function selectPrevious(discard:boolean) {
    await button('版本历史').click()
    await previewPainted(page)
    const previous = page.locator('.history-entry').filter({ hasText:'版本 1' })
    await Promise.all([
      page.waitForEvent('dialog').then(async prompt => {
        expect(prompt.type()).toBe('confirm')
        expect(prompt.message()).toBe('预览中有未保存的输入。确定放弃输入并切换版本吗？取消将保留当前输入。')
        if (discard) await prompt.accept()
        else await prompt.dismiss()
      }),
      isMobile ? previous.tap() : previous.click(),
    ])
  }
  await selectPrevious(false)
  await expect(page.getByText('恢复此版',{exact:true})).toBeHidden()
  await expect(frame(page).locator('h1')).toHaveText('新版')
  await expect(input).toHaveValue('保留输入')
  await selectPrevious(true)
  await button('恢复此版').click()
  await previewPainted(page)
  await check('导出当前数据')
  await button('取消').click()
  await button('返回当前').click()
  await expect(frame(page).locator('h1')).toHaveText('新版')
  expect(downloads).toHaveLength(2)
})
