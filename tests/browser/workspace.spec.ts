import { waitForAppSurface } from './app-surface.ts'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import type { Page } from '@playwright/test'
import { compose, expect, previewPainted, test } from './session.ts'

const appFrame = (p: Page) => p.frameLocator('iframe[title="应用预览"], iframe[title="应用"]')
const appOutput = (p: Page) => appFrame(p).locator('output')
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact:true })
const replyBox = (page: Page) => page.getByLabel('继续描述需求')

async function panel(page: Page, name: '工作区' | '对话') {
  if (await page.locator('.mobile-modes').isVisible()) await btn(page, name).click()
}
async function buildFixture(page: Page) {
  await page.goto('/')
  await compose(page).fill('数据保存回归')
  await btn(page, '开始构建').click()
  await expect(appFrame(page).locator('h1')).toHaveText('测试页')
  return appFrame(page)
}
async function saveAnswer(p: Page, value: string) {
  await appFrame(p).getByLabel('待保存').fill(value)
  const submit = appFrame(p).getByRole('button', { name:'保存', exact:true })
  await waitForAppSurface(submit)
  await submit.click()
}
for (const dirtyCode of [false, true]) {
  test(dirtyCode ? '保存冲突时放弃数据仍可继续保存代码' : '独立预览保存冲突可下载暂存并放弃',
    async ({ page, context }) => {
      await buildFixture(page)
      const [standalone] = await Promise.all([
        context.waitForEvent('page'),
        page.getByRole('link', { name:'在新标签页打开当前应用' }).click(),
      ])
      await expect(appFrame(standalone).locator('h1')).toHaveText('测试页')
      const [stale, winner] = dirtyCode ? [page, standalone] as const : [standalone, page] as const
      if (dirtyCode) {
        await btn(page, '代码').click()
        await page.getByLabel('源代码').press('Control+End')
        await page.keyboard.insertText('<p>保留改动</p>')
        await expect(btn(page, '保存版本')).toBeEnabled()
        await btn(page, '预览').click()
      }
      await winner.bringToFront()
      await saveAnswer(winner, '服务器已保存')
      await expect(winner.getByText('数据已保存')).toBeVisible()
      await stale.bringToFront()
      const [conflict] = await Promise.all([
        stale.waitForResponse(r => r.url().endsWith('/data') && r.request().method() === 'PUT'),
        saveAnswer(stale, '本地暂存'),
      ])
      expect(conflict.status()).toBe(409)
      await expect(btn(stale, '下载暂存')).toBeVisible()
      await previewPainted(stale)
      const [backup] = await Promise.all([
        stale.waitForEvent('download'),
        btn(stale, '下载暂存').click(),
      ])
      expect(JSON.parse(await readFile(await backup.path(), 'utf8'))).toEqual({ answer:'本地暂存' })
      stale.once('dialog', dialog => dialog.accept())
      await stale.getByRole('button', { name:/^放弃/ }).click()
      await expect(appOutput(stale)).toHaveText('服务器已保存')
      await expect(btn(stale, '下载暂存')).toHaveCount(0)
      if (dirtyCode) {
        await btn(page, '代码').click()
        await expect(page.getByLabel('源代码')).toContainText('保留改动')
        await btn(page, '保存版本').click()
        await expect(appFrame(page).getByText('保留改动')).toBeVisible()
        await expect(appOutput(page)).toHaveText('服务器已保存')
      }
    })
}
for (const downloaded of [false, true]) {
  test((downloaded ? '下载 HTML' : '内嵌预览') + '超过容量后正常保存会清除提示',
    async ({ page, browser }, info) => {
      await buildFixture(page)
      let target = page
      if (downloaded) {
        const [download] = await Promise.all([page.waitForEvent('download'), btn(page, '下载应用').click()])
        const filename = info.outputPath('app.html')
        await download.saveAs(filename)
        target = await browser.newPage({
          offline:true, viewport:page.viewportSize(),
          isMobile:info.project.use.isMobile, hasTouch:info.project.use.hasTouch,
        })
        await target.goto(pathToFileURL(filename).href)
      }
      try {
        const warning = target.getByText(/100\s*KB/)
        await saveAnswer(target, '中'.repeat(34000))
        await expect(warning).toBeVisible()
        await saveAnswer(target, '正常短值')
        if (!downloaded) await expect(target.getByText('数据已保存')).toBeVisible()
        await expect(warning).toBeHidden()
        await target.reload()
        await expect(appOutput(target)).toHaveText('正常短值')
      } finally {
        if (downloaded) await target.close()
      }
    })
}

test('追改版本冲突时，连续保存 A、B 在新版重载后仍为 B', async ({ page }) => {
  const frame = await buildFixture(page)
  const run = Promise.withResolvers<void>()
  const savedA = Promise.withResolvers<number>()
  const releaseA = Promise.withResolvers<void>()
  await page.route('**/api/projects/*/jobs', async route => {
    await run.promise
    await route.continue()
  })
  let first = true
  await page.route('**/api/projects/*/data', async route => {
    if (!first) return route.continue()
    first = false
    const response = await route.fetch()
    savedA.resolve(response.status())
    await releaseA.promise
    await route.fulfill({ response })
  })
  try {
    await panel(page, '对话')
    await replyBox(page).fill('继续修改')
    const sent = page.waitForRequest('**/api/projects/*/jobs')
    await btn(page, '发送').click()
    await sent
    await panel(page, '工作区')
    await saveAnswer(page, 'A')
    expect(await savedA.promise).toBe(200)
    await saveAnswer(page, 'B')
    await expect(frame.locator('output')).toHaveText('B')
    const result = page.waitForResponse('**/api/projects/*/workspace')
    run.resolve()
    expect((await (await result).json()).versions).toHaveLength(2)
  } finally {
    run.resolve()
    releaseA.resolve()
  }
  const url = '/api' + new URL(page.url()).pathname + '/workspace'
  await expect.poll(async () => (await (await page.request.get(url)).json()).data.values.answer).toBe('B')
  await expect(frame.locator('output')).toHaveText('B')
  await page.reload()
  await expect(frame.locator('h1')).toHaveText('新版')
  await expect(frame.locator('output')).toHaveText('B')
})

test('追改 POST 已受理但响应未到时刷新，不保留已发草稿', async ({ page }) => {
  const frame = await buildFixture(page)
  const accepted = Promise.withResolvers<number>()
  await page.route('**/api/projects/*/jobs', async route => {
    accepted.resolve((await route.fetch()).status())
  }, { times:1 })
  await panel(page, '对话')
  await replyBox(page).fill('刷新时在途的追改')
  await btn(page, '发送').click()
  expect(await accepted.promise).toBe(202)
  await page.reload()
  await expect(frame.locator('h1')).toHaveText('新版')
  await panel(page, '对话')
  await expect(page.locator('.version-card')).toHaveCount(2)
  await expect(page.locator('.request p').filter({ hasText:'刷新时在途的追改' })).toHaveCount(1)
  await expect(replyBox(page)).toHaveValue('')
  await expect(btn(page, '发送')).toBeDisabled()
})

test('同版本刷新后保留计划模式与已选元素，并按原意发送', async ({ page }) => {
  const frame = await buildFixture(page)
  await page.getByTitle('点选元素', { exact:true }).click()
  await frame.locator('h1').click()
  await expect(page.locator('.selection-chip')).toContainText('h1')
  await btn(page, '创作模式，当前为构建').click()
  await page.getByRole('button', { name:/^计划/ }).click()
  await replyBox(page).fill('只调整这处标题')
  await page.reload()
  await expect(frame.locator('h1')).toHaveText('测试页')
  await panel(page, '对话')
  await expect(replyBox(page)).toHaveValue('只调整这处标题')
  await expect(btn(page, '创作模式，当前为计划')).toBeVisible()
  await expect(page.locator('.selection-chip')).toContainText('h1')
  const sent = page.waitForRequest('**/api/projects/*/jobs')
  await btn(page, '发送').click()
  expect((await sent).postDataJSON()).toMatchObject({
    kind:'plan', instruction:'只调整这处标题', selection:expect.stringContaining('h1'),
  })
  await expect(page.getByLabel('编辑计划')).toBeVisible()
  await expect(page.locator('.version-card')).toHaveCount(1)
})

for (const draft of ['', '下一条草稿']) {
  test('追改和补查均断线，跨版保存冲突重试后' + (draft ? '保留新草稿' : '清除已发消息'), async ({ page }) => {
    const frame = await buildFixture(page)
    await page.route('**/api/projects/*/jobs', async route => {
      await route.fetch()
      await route.abort('failed')
    }, { times:1 })
    await page.route('**/api/projects/*/workspace', route => route.abort('failed'), { times:1 })
    await panel(page, '对话')
    await replyBox(page).fill('断线追改')
    await btn(page, '发送').click()
    await expect(page.locator('.work-error')).toBeVisible()
    if (draft) await replyBox(page).fill(draft)
    const url = '/api' + new URL(page.url()).pathname + '/workspace'
    await expect.poll(async () => (await (await page.request.get(url)).json()).versions.length).toBe(2)
    await panel(page, '工作区')
    await saveAnswer(page, 'B')
    await expect(frame.locator('h1')).toHaveText('新版')
    await expect(appOutput(page)).toHaveText('B')
    await expect(page.locator('.work-error')).toHaveCount(0)
    await panel(page, '对话')
    await expect(replyBox(page)).toHaveValue(draft)
    await expect(btn(page, '发送')).toBeEnabled({ enabled:!!draft })
    await expect(page.locator('.request p').filter({ hasText:'断线追改' })).toHaveCount(1)
  })
}

test('刷新预览期间保存断线，保留暂存并重试成功', async ({ page }) => {
  await buildFixture(page)
  const ready = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  await page.route('**/api/projects/*/workspace', async route => {
    const response = await route.fetch()
    ready.resolve()
    await release.promise
    await route.fulfill({ response })
  })
  await page.route('**/api/projects/*/data', route => route.abort('failed'), { times:1 })
  try {
    await page.getByTitle('刷新预览', { exact:true }).click()
    await ready.promise
    await saveAnswer(page, '刷新中新值')
    await expect(btn(page, '下载暂存')).toBeVisible()
  } finally { release.resolve() }
  await expect(page.getByText(/刷新期间收到新的数据/)).toBeVisible()
  await page.unroute('**/api/projects/*/workspace')
  await expect(appOutput(page)).toHaveText('刷新中新值')
  await btn(page, '重试').click()
  await expect(page.getByText('数据已保存')).toBeVisible()
  await page.reload()
  await expect(appOutput(page)).toHaveText('刷新中新值')
})
