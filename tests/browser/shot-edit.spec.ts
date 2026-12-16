import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'

const config = parseStudio({
  title: '读书会工作室', subtitle: '编辑每个镜头', entity: '栏目', focus: '整理内容',
  topics: ['读者反馈'], channels: ['视频号'], ai: true, calendar: false, insights: false, accent: '#155e51',
  formats: [
    { id: 'script', label: '脚本', hint: '写对白', instruction: '提供脚本' },
    { id: 'video', label: '分镜', hint: '描述画面', instruction: '提供分镜' },
    { id: 'article', label: '文章', hint: '写文章', instruction: '提供文章' },
  ],
})
const candidate = '镜头 1｜7秒｜画面：书页｜口播：候选稿'

async function setup(page: Page) {
  if (page.viewportSize()!.width < 500) await page.setViewportSize({ width: 320, height: 640 })
  const moduleURL = new URL('../../bridge/studio/compile.ts', import.meta.url)
  const { compileStudio }: { compileStudio(input: StudioConfig): SourceFiles } = await import(moduleURL.href)
  const files = compileStudio(config)
  const sandbox = await readFile(new URL('../../shared/sandbox.html', import.meta.url), 'utf8')
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.route('**/*', route => route.abort())
  const origin = 'http://127.0.0.1:11915/shot-edit'
  await page.route(origin, route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body></body>' }))
  await page.goto(origin)
  await page.evaluate(({ files, sandbox, candidate }) => {
    const db = { brands: [{ id: 'a', name: '书架', audience: '', voice: '', facts: '' }],
      active: 'a', docs: [], tasks: [], signals: [], topics: [] }
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts', 'allow-forms')
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = ({ data }) => {
      if (data.type === 'runtime-error') console.error(data.type)
      if (data.type !== 'save' && data.type !== 'content-request') return
      const row = document.createElement('script')
      row.type = 'application/json'
      row.className = data.type
      row.textContent = data.type === 'save' ? data.values.editorialWorkspace1.docs[0].text : data.input
      document.body.append(row)
      if (data.type === 'content-request') {
        row.dataset.instruction = data.instruction
        port1.postMessage({ type: 'content-result', token: data.token, text: candidate })
      }
    }
    frame.onload = () => frame.contentWindow!.postMessage({
      type: 'mount', files, values: { editorialWorkspace1: db }, contentAI: true, contentGrant: true,
    }, '*', [port2])
    frame.srcdoc = sandbox
    document.body.append(frame)
  }, { files, sandbox, candidate })
  const app = page.frameLocator('iframe')
  const button = (name: string) => app.getByRole('button', { name, exact: true })
  const field = (name: string) => app.getByLabel(name, { exact: true })
  const body = field('正文')
  const pick = field('选择镜头')
  const confirm = app.getByRole('dialog', { name: '请确认' })
  const saves = page.locator('script.save')
  const requests = page.locator('script.content-request')
  async function insert(picture: string, speech: string, time: string) {
    await button('新增镜头').click()
    await field('画面').fill(picture)
    await field('口播').fill(speech)
    await field('时长（秒）').fill(time)
    await button('写入正文').click()
  }
  async function checkLayout() {
    expect(await app.locator('html').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
    expect(errors).toEqual([])
  }
  await button('写脚本').click()
  await field('稿件标题').fill('林间书展')
  return { app, button, field, body, pick, confirm, saves, requests, insert, checkLayout }
}

test('脚本单镜编辑、删除确认、撤销与重开均以可见正文为准', async ({ page }) => {
  const { app, button, field, body, pick, confirm, saves, insert, checkLayout } = await setup(page)
  const first = '镜头 1｜4秒｜画面：门口｜口播：你好'
  const second = '镜头 2｜3秒｜画面：书架｜口播：欢迎'
  const edited = '镜头 1｜8秒｜画面：窗口｜口播：请进'
  await insert('门口', '你好', '4')
  await insert('书架', '欢迎', '3')
  await expect(body).toHaveValue(first + '\n' + second)
  await pick.selectOption({ index: 0 })
  await button('编辑镜头').click()
  await expect(field('画面')).toHaveValue('门口')
  await field('画面').fill('窗口')
  await field('口播').fill('请进')
  await field('时长（秒）').fill('8')
  await button('写入正文').click()
  await expect(body).toHaveValue(edited + '\n' + second)
  await expect(app.locator('.st-media')).toContainText('窗口')
  await button('删除镜头').click()
  await confirm.getByRole('button', { name: '取消' }).click()
  await expect(body).toHaveValue(edited + '\n' + second)
  await button('删除镜头').click()
  await confirm.getByRole('button', { name: '确定' }).click()
  await expect(body).toHaveValue(second.replace('镜头 2', '镜头 1'))
  await button('撤销镜头改动').click()
  await expect(body).toHaveValue(edited + '\n' + second)
  await app.locator('nav [data-page=library]').click()
  await expect(confirm).toContainText('尚未保存')
  await confirm.getByRole('button', { name: '取消' }).click()
  await expect(saves).toHaveCount(0)
  await button('保存草稿').click()
  await expect(saves).toHaveCount(1)
  expect(await saves.first().textContent()).toBe(edited + '\n' + second)
  await button('打开编辑').click()
  await expect(body).toHaveValue(edited + '\n' + second)
  await expect(pick.locator('option')).toHaveCount(2)
  await expect(button('撤销镜头改动')).toHaveCount(0)
  await checkLayout()
})

test('分镜保留旧段落，直接改正文与采纳候选稿后不再使用旧索引和撤销记录', async ({ page }) => {
  const { app, button, field, body, pick, requests, confirm, insert, checkLayout } = await setup(page)
  await button('分镜').click()
  const manual = '题记\n0–3秒，场景一：旧段落。\n\n镜头 5 | 5 秒 | 画面:门外|口播:旧台词\n脚注原样  '
  await body.fill(manual)
  await button('核对发送内容').click()
  await insert('林中', '问好', '6')
  const appended = manual + '\n镜头 6｜6秒｜画面：林中｜口播：问好'
  await expect(body).toHaveValue(appended)
  await expect(pick.locator('option')).toHaveCount(2)
  await button('申请生成候选稿').click()
  await expect(app.getByText(/编辑内容已变/)).toBeVisible()
  await expect(requests).toHaveCount(0)
  const shown = await field('待发送原文').textContent()
  const instruction = await field('发送指令').inputValue()
  expect(shown!.endsWith(appended)).toBe(true)
  await button('申请生成候选稿').click()
  await expect(requests).toHaveCount(1)
  expect(await requests.first().textContent()).toBe(shown)
  expect(await requests.first().getAttribute('data-instruction')).toBe(instruction)
  await expect(body).toHaveValue(appended)
  await button('采纳并替换正文').click()
  await confirm.getByRole('button', { name: '确定' }).click()
  await expect(body).toHaveValue(candidate)
  await expect(pick.locator('option')).toHaveCount(1)
  await expect(button('撤销镜头改动')).toHaveCount(0)
  await button('编辑镜头').click()
  await expect(field('画面')).toHaveValue('书页')
  await field('口播').fill('临时改动')
  await field('口播').press('Escape')
  await expect(confirm).toContainText('放弃尚未写入正文')
  await confirm.getByRole('button', { name: '确定' }).click()
  await expect(body).toHaveValue(candidate)
  await insert('尾声', '', '1')
  await body.fill('旧稿仍然可手写')
  await expect(pick).toHaveCount(0)
  await expect(button('撤销镜头改动')).toHaveCount(0)
  await button('文章').click()
  await expect(button('新增镜头')).toHaveCount(0)
  await expect(body).toHaveValue('旧稿仍然可手写')
  await checkLayout()
})

test('时长与分隔符校验不吞稿，超出素材或存储上限时仍可纠正', async ({ page }) => {
  const { app, button, field, body, saves, requests, checkLayout } = await setup(page)
  await button('新增镜头').click()
  const dialog = app.getByRole('dialog')
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await expect(button('写入正文')).toBeInViewport({ ratio: 1 })
  const time = field('时长（秒）')
  for (const bad of ['', '0', '-1', '1.5', '601', '1e2']) {
    await time.fill(bad)
    await button('写入正文').click()
    await expect(dialog.getByRole('alert')).toContainText('1 至 600')
  }
  await time.fill('600')
  await button('写入正文').click()
  await expect(dialog.getByRole('alert')).toContainText('至少填写')
  for (const bad of ['分隔｜符', '一|二', '分\n行']) {
    await field('画面').fill(bad)
    await button('写入正文').click()
    await expect(dialog.getByRole('alert')).toContainText('换行与竖线')
    await expect(field('画面')).toHaveValue(bad)
    await expect(body).toHaveValue('')
  }
  await field('画面').fill('长'.repeat(34000))
  await button('写入正文').click()
  await expect(body).toHaveValue('镜头 1｜600秒｜画面：' + '长'.repeat(34000) + '｜口播：')
  await checkLayout()
  await button('核对发送内容').click()
  await expect(button('申请生成候选稿')).toBeDisabled()
  await expect(requests).toHaveCount(0)
  await button('审定入库').click()
  await expect(app.locator('#st-status')).toContainText('存储空间不足')
  await expect(saves).toHaveCount(0)
  await button('编辑镜头').click()
  await expect(field('画面')).toHaveValue('长'.repeat(34000))
  await field('画面').fill('远景')
  await button('写入正文').click()
  await button('审定入库').click()
  const corrected = '镜头 1｜600秒｜画面：远景｜口播：'
  await expect(saves).toHaveCount(1)
  expect(await saves.first().textContent()).toBe(corrected)
  await button('打开编辑').click()
  await expect(body).toHaveValue(corrected)
  await checkLayout()
})
