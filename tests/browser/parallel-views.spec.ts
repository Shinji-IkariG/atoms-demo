import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { button, test } from './manual-session.ts'
import { expect, previewPainted } from './session.ts'

const app = (page: Page) => page.frameLocator('iframe[title="应用预览"], iframe[title="应用"]')

async function createList(page: Page, url: string) {
  await page.goto(url)
  await page.getByRole('button', { name:/^空白副本（\d+），试用已生成应用$/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /发稿清单/ }).click()
  await expect(app(page).locator('#title')).toBeVisible()
  await previewPainted(page)
  return page.url()
}

async function edit(page: Page, title: string) {
  await app(page).locator('#title').fill(title)
  await app(page).locator('#date').fill('2028-04-05')
}

async function save(page: Page, status: number) {
  const response = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/data'))
  await app(page).locator('#save').click()
  expect((await response).status()).toBe(status)
}

test('旧页先编辑再遇保存冲突，取消重载可下载，切换项目及会话不会串数据', async ({
  page, context, request, manualURL,
}) => {
  const second = await createList(page, manualURL)
  const first = await createList(page, manualURL)
  expect(first).not.toBe(second)
  const workspace = manualURL + '/api' + new URL(first).pathname + '/workspace'
  const read = async () => {
    const response = await page.request.get(workspace)
    expect(response.status()).toBe(200)
    return (await response.json()).data
  }
  const draft = '旧页草稿', saved = '新页追加'
  await edit(page, draft)
  const [other] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: '在新标签页打开当前应用' }).click(),
  ])
  await edit(other, saved)
  await save(other, 200)
  const committed = await read()
  expect(committed.values.postPlan).toContainEqual(expect.objectContaining({ title: saved }))
  expect(JSON.stringify(committed)).not.toContain(draft)
  await page.bringToFront()
  await expect(app(page).locator('#title')).toHaveValue(draft)
  await save(page, 409)
  await expect(page.getByRole('alert').filter({ hasText: '有未保存的应用数据' })).toBeVisible()

  const discard = button(page, '放弃并重载')
  const prompts: string[] = []
  // click 完成时，确认框事件及其处理可能尚未结束。
  async function respondToDiscard(action: 'dismiss' | 'accept') {
    await Promise.all([
      page.waitForEvent('dialog').then(async dialog => {
        await dialog[action]()
        expect(dialog.type()).toBe('confirm')
      }),
      discard.click(),
    ])
  }
  page.on('dialog', dialog => prompts.push(dialog.message()))
  await respondToDiscard('dismiss')
  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toMatch(/尚未保存.*放弃.*重新载入/)
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, '下载暂存').click()])
  const backup = JSON.parse(await readFile(await file.path(), 'utf8'))
  expect(backup.postPlan).toContainEqual(expect.objectContaining({ title: draft, date: '2028-04-05' }))
  expect(JSON.stringify(backup)).not.toContain(saved)
  expect(await read()).toEqual(committed)

  // 独立请求上下文先建立自己的会话，再尝试读取已有项目。
  expect((await request.get(manualURL + '/api/projects')).status()).toBe(200)
  const denied = await request.get(workspace)
  expect(denied.status()).toBe(404)
  expect(await denied.text()).not.toContain(saved)

  await respondToDiscard('accept')
  expect(prompts).toEqual([prompts[0], prompts[0]])
  const records = app(page).locator('#records')
  await expect(records).toContainText(saved)
  await expect(records).not.toContainText(draft)
  await expect(button(page, '下载暂存')).toHaveCount(0)
  await page.goto(second)
  await expect(app(page).locator('#title')).toBeVisible()
  await expect(records).toHaveCount(1)
  await expect(records).not.toContainText(saved)
  await expect(records).not.toContainText(draft)
  await page.goto(first)
  await expect(records).toContainText(saved)
  expect(await read()).toEqual(committed)
})
