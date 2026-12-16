import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'

const config = parseStudio({
  title: '山海编辑室', subtitle: '从手稿到日历', entity: '品牌', focus: '介绍春季活动',
  topics: ['春日见闻'], channels: ['周刊', '短视频'],
  formats: [
    { id: 'article', label: '专栏', hint: '记录见闻', instruction: '写一篇专栏' },
    { id: 'script', label: '脚本', hint: '描述画面', instruction: '写一段脚本' },
  ],
  ai: false, calendar: true, insights: false, accent: '#326653',
})

test('两个品牌同日排期，手写稿件、审定和待办状态相互隔离', async ({ page }) => {
  const moduleURL = new URL('../../bridge/studio/compile.ts', import.meta.url)
  const { compileStudio }: { compileStudio(input: StudioConfig): SourceFiles } = await import(moduleURL.href)
  const files = compileStudio(config)
  const sandbox = await readFile(new URL('../../shared/sandbox.html', import.meta.url), 'utf8')
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.route('**/*', route => route.abort())
  const origin = 'http://127.0.0.1:11915/studio'
  await page.route(origin, route => route.fulfill({contentType:'text/html',body:'<!doctype html><html><body></body></html>'}))
  await page.goto(origin)
  await page.evaluate(({ files, sandbox }) => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts', 'allow-forms')
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = ({ data }) => {
      if (['content-request', 'runtime-error', 'storage-full'].includes(data.type)) console.error(data.type)
    }
    frame.onload = () => frame.contentWindow!.postMessage({
      type: 'mount', files, values: {}, contentAI: false, contentGrant: false,
    }, '*', [port2])
    frame.srcdoc = sandbox
    document.body.append(frame)
  }, { files, sandbox })

  const app = page.frameLocator('iframe')
  const button = (name: string) => app.getByRole('button', { name, exact: true })
  const overview = () => app.locator('nav').getByRole('button', { name: /概览/ }).click()
  const first = { brand: '雾谷书屋', format: '专栏', title: '诗集夜读', body: '灯下翻到第三页，窗外落起小雨。', channel: '周刊', time: '09:15' }
  const second = { brand: '溪岸陶坊', format: '脚本', title: '拉坯初体验', body: '近景：双手扶稳陶泥，转盘开始旋转。', channel: '短视频', time: '14:30' }
  const day = '2032-04-17'
  const cards = app.locator('article').filter({ hasText: '查看稿件快照' })

  async function schedule(item: typeof first, other: typeof first) {
    await app.locator('#start-brand').click()
    await app.locator('#brand-name').fill(item.brand)
    await app.locator('#brand-save').click()
    await expect(app.locator('#active-brand-name')).toHaveText(item.brand)
    await expect(app.locator('body')).not.toContainText(other.title)
    await button('写' + item.format).click()
    await app.getByLabel('稿件标题').fill(item.title)
    await app.getByLabel('正文', { exact: true }).fill(item.body)
    await button('保存草稿').click()
    await expect(button('打开编辑')).toBeVisible()
    await expect(button('加入日历')).toHaveCount(0)
    await button('打开编辑').click()
    await expect(app.getByLabel('正文', { exact: true })).toHaveValue(item.body)
    await button('审定入库').click()
    await expect(app.locator('.lib-approved')).toHaveText('已审核')
    await button('加入日历').click()
    await expect(app.getByLabel('已审定稿件').locator('option')).toHaveText([item.format + ' · ' + item.title])
    await expect(app.locator('.snapshot')).toHaveText(item.body)
    await app.getByLabel('计划时间').fill(day + 'T' + item.time)
    await app.getByLabel('发布渠道').fill(item.channel)
    await button('保存排期').click()
    await expect(app.getByRole('heading', { name: day, exact: true })).toBeVisible()
    await expect(cards).toHaveCount(1)
    await expect(cards).toContainText(item.title)
    await expect(cards).toContainText(item.time)
    await expect(cards).toContainText(item.channel)
    await expect(app.locator('body')).not.toContainText(other.title)
    await cards.locator('summary').click()
    await expect(cards.locator('.snapshot')).toHaveText(item.body)
    await expect(button('标记完成')).toBeVisible()
  }

  await schedule(first, second)
  await button('标记完成').click()
  await expect(button('恢复待办')).toBeVisible()
  await overview()
  await schedule(second, first)
  await overview()
  await button('切换品牌').click()
  await button('切换到' + first.brand).click()
  await expect(app.locator('#active-brand-name')).toHaveText(first.brand)
  await expect(app.locator('.ov-doc')).toHaveCount(1)
  await expect(app.locator('.ov-doc')).toContainText(first.title)
  await button('查看稿件').click()
  await expect(app.locator('body')).not.toContainText(second.title)
  await button('在日历中查看').click()
  await expect(app.getByRole('heading', { name: day, exact: true })).toBeVisible()
  await expect(button('保存调整')).toHaveCount(0)
  await expect(cards).toHaveCount(1)
  await expect(cards).toContainText(first.title)
  await expect(button('恢复待办')).toBeVisible()
  await cards.locator('summary').click()
  await expect(cards.locator('.snapshot')).toHaveText(first.body)
  expect(errors).toEqual([])
})
