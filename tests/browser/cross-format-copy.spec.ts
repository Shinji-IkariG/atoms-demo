import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'

const config = parseStudio({
  title: '书展编辑室', subtitle: '同一选题写成不同稿件', entity: '品牌', focus: '春季阅读',
  topics: ['春日阅读'], channels: ['周刊'],
  formats: [
    { id: 'article', label: '专栏', hint: '记录见闻', instruction: '写一篇专栏' },
    { id: 'script', label: '脚本', hint: '描述画面', instruction: '写一段脚本' },
    { id: 'video', label: '分镜', hint: '镜头规划', instruction: '设计镜头' },
  ],
  ai: false, calendar: true, insights: true, accent: '#326653',
})
const source = {
  id: 'primary', brandId: 'a', format: 'article', title: '林间书展', status: 'approved',
  brief: '核心论点：保护林地\n段落提纲：第一部分\n  第二部分', text: '林间读书。', updated: 123,
  topicId: 'topic', signalId: 'signal', parentId: 'older', extra: '旧版资料',
}

async function setup(page: Page, doc = source) {
  const db = {
    active: 'a', brands: ['a','b'].map(id => ({ id, name: '书店' + id, audience: '成人', facts: '', voice: '' })),
    docs: [doc, { ...source, id: 'other', brandId: 'b', title: '他人稿件' }],
    topics: [{ id: 'topic', brandId: 'a', question: '春天看什么', intent: '', answer: '', evidence: '' }],
    signals: [{ id: 'signal', brandId: 'a', question: '书展推荐', source: '读者', note: '', date: '2032-04-17', mentioned: true }],
    tasks: [{ id: 'slot', brandId: 'a', docId: doc.id, title: doc.title, text: doc.text, channel: '周刊',
      at: '2032-04-17T09:00', status: 'planned', updated: 123 }],
  }
  const moduleURL = new URL('../../bridge/studio/compile.ts', import.meta.url)
  const { compileStudio }: { compileStudio(input: StudioConfig, topics: boolean): SourceFiles } = await import(moduleURL.href)
  const files = compileStudio(config, true)
  const sandbox = await readFile(new URL('../../shared/sandbox.html', import.meta.url), 'utf8')
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.route('**/*', route => route.abort())
  const origin = 'http://127.0.0.1:11915/studio'
  await page.route(origin, route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body></body>' }))
  await page.goto(origin)
  await page.evaluate(({ files, sandbox, db }) => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts', 'allow-forms')
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = ({ data }) => {
      if (['content-request', 'runtime-error'].includes(data.type)) console.error(data.type)
      if (data.type === 'save') {
        const snapshot = document.createElement('script')
        snapshot.type = 'application/json'
        snapshot.textContent = JSON.stringify(data.values.editorialWorkspace1)
        document.body.append(snapshot)
      }
    }
    frame.onload = () => frame.contentWindow!.postMessage({
      type: 'mount', files, values: { editorialWorkspace1: db }, contentAI: false, contentGrant: false,
    }, '*', [port2])
    frame.srcdoc = sandbox
    document.body.append(frame)
  }, { files, sandbox, db })

  const app = page.frameLocator('iframe')
  const button = (name: string) => app.getByRole('button', { name, exact: true })
  const library = app.locator('nav [data-page=library]')
  const snapshots = page.locator('script[type="application/json"]')
  async function saved(count: number, added = 1) {
    await expect(snapshots).toHaveCount(count)
    const value = JSON.parse((await snapshots.last().textContent())!)
    expect({ ...value, docs: value.docs.slice(added) }).toEqual(db)
    expect(value.docs[0].id).not.toBe(doc.id)
    expect(errors).toEqual([])
    return value.docs[0]
  }
  await library.click()
  await expect(app.locator('body')).not.toContainText('他人稿件')
  return { app, button, library, snapshots, saved }
}

test('已审专栏改写为脚本，保存失败可重试，保留原稿和排期，继续编辑只更新副本', async ({ page }) => {
  const { app, button, library, snapshots, saved } = await setup(page)
  await button('编辑').click()
  await expect(app.getByLabel('段落提纲')).toHaveValue('第一部分\n第二部分')
  await button('脚本').click()
  await expect(app.getByText(/源自《林间书展》/)).toBeVisible()
  await expect(app.getByLabel('创作需求')).toHaveValue(source.brief)
  await library.click()
  await expect(app.getByRole('dialog')).toContainText('有编辑尚未保存')
  await button('取消').click()
  await app.getByLabel('稿件标题').fill('书展短剧')
  const body = app.getByLabel('正文', { exact: true })
  await body.fill('字'.repeat(34000))
  await button('保存草稿').click()
  await expect(app.locator('#st-status')).toContainText('存储空间不足')
  await expect(snapshots).toHaveCount(0)
  await expect(body).toHaveValue('字'.repeat(34000))
  await body.fill('第一幕')
  await button('保存草稿').click()
  const draft = await saved(1)
  expect(draft).toMatchObject({ parentId: source.id, topicId: 'topic', signalId: 'signal',
    brandId: 'a', format: 'script', title: '书展短剧', text: '第一幕', status: 'draft' })
  await expect(button('加入日历')).toHaveCount(0)
  await button('打开编辑').click()
  await app.getByLabel('分场与对白').fill('对白补充')
  await button('审定入库').click()
  const approved = await saved(2)
  expect(approved).toMatchObject({ id: draft.id, status: 'approved', parentId: source.id })
  expect(approved.brief).toContain('对白补充')
  await button('来源 · 专栏').click()
  await expect(button('衍生稿 · 脚本 · 书展短剧')).toBeVisible()
  await expect(button('加入日历')).toBeVisible()
  await button('打开编辑').click()
  await expect(app.getByLabel('段落提纲')).toHaveValue('第一部分\n第二部分')
})

test('草稿未保存时可取消切换，确认后带入修改直接审定，原稿修改仍可找回', async ({ page }) => {
  const { app, button, snapshots, saved } = await setup(page, { ...source, status: 'draft' })
  await button('编辑').click()
  await app.getByLabel('段落提纲').fill('未保存提纲')
  await app.getByLabel('正文', { exact: true }).fill('新台词')
  await button('脚本').click()
  await expect(app.getByRole('dialog')).toContainText('原稿不变')
  await button('取消').click()
  await expect(app.getByLabel('段落提纲')).toHaveValue('未保存提纲')
  await button('脚本').click()
  await button('确定').click()
  await expect(app.getByLabel('创作需求')).toHaveValue(/未保存提纲/)
  await expect(snapshots).toHaveCount(0)
  await button('审定入库').click()
  const child = await saved(1)
  expect(child).toMatchObject({ format: 'script', text: '新台词', status: 'approved', parentId: source.id })
  expect(child.brief).toContain('未保存提纲')
  await button('来源 · 专栏').click()
  await button('打开编辑').click()
  await expect(app.getByText('已恢复本次会话的未保存修改。')).toBeVisible()
  await expect(app.getByLabel('段落提纲')).toHaveValue('未保存提纲')
})

test('停用格式另存后从脚本制作分镜，沿用选题及观测并逐级回溯', async ({ page }) => {
  const { app, button, saved } = await setup(page, { ...source, format: 'graphic' })
  await button('查看详情与预览').click()
  await app.getByLabel('新稿格式').selectOption('script')
  await button('另存为新稿').click()
  await button('保存草稿').click()
  const script = await saved(1)
  expect(script).toMatchObject({ format: 'script', parentId: source.id, topicId: 'topic', signalId: 'signal' })
  await button('从脚本制作分镜').click()
  await button('审定入库').click()
  const video = await saved(2, 2)
  expect(video).toMatchObject({ format: 'video', parentId: script.id, topicId: 'topic', signalId: 'signal',
    title: source.title + ' · 分镜', text: source.text })
  await button('来源 · 脚本').click()
  await expect(button('来源 · 原格式：graphic（已停用，只读）')).toBeVisible()
})
