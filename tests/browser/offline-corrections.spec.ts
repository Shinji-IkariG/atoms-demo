import { waitForAppSurface } from './app-surface.ts'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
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

const versionId = 'a'

async function exporter(page: Page, info: TestInfo, files: SourceFiles, title: string) {
  const id = '11111111-1111-4111-8111-111111111111'
  const active = { id:versionId, number:1, notes:'完成', createdAt:2, verification:null,
    files, scenario:null, previousScenario:null }
  const project = { id, title:config.title, prompt:'整理稿件', revision:1, activeId:active.id,
    activeNumber:1, createdAt:1, updatedAt:2 }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[], active, versions:[active], data:{ revision:0, values:{} },
  } }))
  await page.route('**/versions/*/verification', route => route.fulfill({ json:{ ...route.request().postDataJSON(), at:Date.now() } }))
  await page.goto('/projects/' + id)
  return async function download(name: string) {
    const pending = page.waitForEvent('download')
    await page.getByRole('button', { name:'下载应用' }).click()
    const path = info.outputPath(name)
    await (await pending).saveAs(path)
    expect((await readFile(path, 'utf8')).includes(title)).toBe(false)
    return pathToFileURL(path).href
  }
}

test('离线排期从稿件更正后立即刷新、重开和再次下载', async ({ page, browser, isMobile, hasTouch }, info) => {
  const url = new URL('../../bridge/studio/compile.ts', import.meta.url)
  const { compileStudio }: { compileStudio(input: StudioConfig): SourceFiles } = await import(url.href)
  const title = '河湾观鸟笔记'
  const download = await exporter(page, info, compileStudio(config), title)
  const file = await download('first.html')
  const offline = await browser.newContext({ offline:true, viewport:page.viewportSize(), isMobile, hasTouch })
  const errors: string[] = []
  offline.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  offline.on('page', tab => tab.on('pageerror', error => errors.push(error.message)))
  offline.on('request', req => { if (/^https?:/.test(req.url())) errors.push('网络请求') })
  try {
    const tab = await offline.newPage()
    await tab.goto(file)
    const app = tab.frameLocator('iframe')
    const click = (name:string) => app.getByRole('button', { name, exact:true }).click()
    await waitForAppSurface(app.locator('#start-brand'))
    await app.locator('#start-brand').click()
    await app.locator('#brand-name').fill('白鹭社')
    await app.locator('#brand-save').click()
    await click('写专栏')
    await app.getByLabel('稿件标题').fill(title)
    await app.getByLabel('正文', { exact:true }).fill('清晨，白鹭飞过河湾。')
    await click('审定入库')
    await click('加入日历')
    await app.getByLabel('计划时间').fill('2035-04-17T09:15')
    await app.getByLabel('发布渠道').fill('周刊')
    await click('保存排期')
    await click('标记完成')
    await tab.reload()
    await waitForAppSurface(app.getByRole('button', { name:'查看稿件', exact:true }))
    await click('查看稿件')
    await expect(app.getByText('已完成', { exact:true })).toBeVisible()
    await click('在日历中查看')
    await click('恢复待办')
    await tab.reload()
    await expect(app.locator('.ov-doc')).toContainText(title)
    await waitForAppSurface(app.getByRole('button', { name:'查看安排', exact:true }))
    await click('查看安排')
    await expect(app.getByRole('button', { name:'标记完成' })).toBeVisible()
    const tasks = await tab.evaluate(key => JSON.parse(localStorage.getItem(key)!).editorialWorkspace1.tasks, 'atoms:' + versionId)
    expect(tasks).toMatchObject([{ title, status:'planned' }])
    await tab.close()

    const second = await download('second.html')
    const reopened = await offline.newPage()
    await reopened.goto(file)
    await expect(reopened.frameLocator('iframe').locator('.ov-doc')).toContainText(title)
    await expect(reopened.frameLocator('iframe').getByRole('button', { name:'查看安排' })).toBeVisible()
    await expect(reopened.locator('output')).toBeEmpty()
    const fresh = await browser.newContext({ offline:true, viewport:page.viewportSize(), isMobile, hasTouch })
    try {
      const copy = await fresh.newPage()
      await copy.goto(second)
      await expect(copy.frameLocator('iframe').locator('#start-brand')).toBeVisible()
    } finally {
      await fresh.close()
    }
    expect(errors).toEqual([])
  } finally {
    await offline.close()
  }
})

test('异步写入确认后立即刷新，保留同一条记录的最后一次更正', async ({ page, context }, info) => {
  const title = '白瓷杯'
  const download = await exporter(page, info, {
    html:'<input aria-label="品名"><button>确认</button><button>更正</button><p></p>',
    css:'',
    js:`
      const field = document.querySelector('input')
      const result = document.querySelector('p')
      const show = item => {
        field.value = item.name
        result.textContent = item.name + item.status
      }
      const saved = appStore.get('item', null)
      if (saved) show(saved)
      document.querySelectorAll('button').forEach((button, index) => {
        button.onclick = async () => {
          const item = { name:field.value, status:index ? '待复核' : '已确认' }
          await new Promise(resolve => setTimeout(resolve, 50))
          if (appStore.set('item', item)) show(item)
        }
      })
    `,
  }, title)
  const file = await download('async.html')
  const errors: string[] = []
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(file)
  await context.setOffline(true)
  const app = page.frameLocator('iframe')
  await app.getByLabel('品名').fill(title)
  await waitForAppSurface(app.getByText('确认', { exact:true }))
  await app.getByText('确认', { exact:true }).click()
  await expect(app.locator('p')).toHaveText(title + '已确认')
  await app.getByText('更正', { exact:true }).click()
  await expect(app.locator('p')).toHaveText(title + '待复核')
  await page.reload()
  await expect(app.locator('p')).toHaveText(title + '待复核')
  await expect(page.locator('output')).toBeEmpty()
  expect(errors).toEqual([])
})
