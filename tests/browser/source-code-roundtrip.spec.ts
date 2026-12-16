import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import type { SourceFiles, Workspace } from '../../shared/contracts.ts'
import { button, preview, test } from './manual-session.ts'
import { expect, previewPainted } from './session.ts'

const record = '仅项目保存的春日稿件'

async function download(page: Page, label: string, filename: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, label).click()])
  expect(file.suggestedFilename()).toBe(filename)
  return file.path()
}

async function checkExports(page: Page, name: string, files: SourceFiles, draft: boolean) {
  const label = draft ? '下载草稿 ZIP' : '下载源码 ZIP'
  await expect(button(page, label)).toHaveAttribute('title', /不包含应用数据/)
  const zip = await download(page, label, name + (draft ? '-draft' : '') + '-source.zip')
  // Use a standard ZIP reader and stream only known entries, never writing archive paths.
  const names = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).trimEnd().split('\n')
  expect(names.sort()).toEqual(['README.txt', 'index.html', 'main.js', 'style.css'])
  const entry = (file: string) => execFileSync('unzip', ['-p', zip, file])
  expect(entry('index.html')).toEqual(Buffer.from(files.html))
  expect(entry('style.css')).toEqual(Buffer.from(files.css))
  expect(entry('main.js')).toEqual(Buffer.from(files.js))
  const guide = entry('README.txt').toString('utf8')
  for (const term of ['预览片段', 'style.css', 'main.js', '不包含项目数据', 'appStore', 'appAI', '离线 HTML', '无法使用 AI']) {
    expect(guide).toContain(term)
  }
  const notice = button(page, '下载应用')
  await expect(notice).toHaveAttribute('aria-description', /不含项目数据/)
  await expect(notice).toHaveAttribute('aria-description', draft ? /含未保存的代码/ : /^(?!.*未保存)/)
  const html = await download(page, '下载应用', name + '.html')
  await button(page, '关闭下载说明').click()
  const body = await readFile(html, 'utf8')
  expect((await readFile(zip)).includes(record)).toBe(false)
  expect(body).not.toContain(record)
  const offline = await page.context().newPage()
  await offline.route('**/*', route => route.request().url() === 'http://127.0.0.1/offline.html'
    ? route.fulfill({ body, contentType: 'text/html' }) : route.abort())
  await offline.goto('http://127.0.0.1/offline.html')
  const app = offline.frameLocator('iframe[title="应用"]')
  await expect(app.locator('#roundtrip')).toHaveText('春日 🌱 已加载')
  await expect(app.locator('#roundtrip')).toHaveCSS('color', 'rgb(12, 34, 56)')
  await expect(app.locator('#records')).not.toContainText(record)
  await offline.close()
}

test('手动副本的代码草稿和保存版本均可解包和独立运行', async ({ page, manualURL }) => {
  await page.goto(manualURL)
  await page.getByRole('button', { name:/^空白副本（\d+），试用已生成应用$/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /发稿清单/ }).click()
  const app = preview(page)
  await expect(app.locator('#records')).toBeAttached()
  await previewPainted(page)
  await app.locator('#title').fill(record)
  await app.locator('#date').fill('2028-04-05')
  await app.locator('#save').click()
  await expect(page.getByText('数据已保存')).toBeVisible()
  const url = '/api' + new URL(page.url()).pathname + '/workspace'
  const workspace: Workspace = await (await page.request.get(manualURL + url)).json()
  expect(JSON.stringify(workspace.data.values)).toContain(record)
  const title = workspace.project.title
  expect(title).toContain('发稿清单')
  const files = { ...workspace.active!.files }
  await button(page, '代码').click()
  for (const [file, key, addition] of [
    ['index.html', 'html', '<p id="roundtrip">春日 🌱</p>'],
    ['style.css', 'css', '#roundtrip { color: rgb(12, 34, 56); }'],
    ['main.js', 'js', ';document.getElementById("roundtrip").append(" 已加载")'],
  ] as const) {
    await button(page, file).click()
    await page.getByLabel('源代码').press('Control+End')
    await page.keyboard.insertText(addition)
    await expect(page.getByLabel('源代码')).toContainText(addition)
    files[key] += addition
  }
  await checkExports(page, title + '-v1', files, true)
  await button(page, '保存版本').click()
  await expect(button(page, '版本历史')).toContainText('v2')
  await page.reload()
  await expect(app.locator('#records')).toContainText(record)
  await button(page, '代码').click()
  await checkExports(page, title + '-v2', files, false)
})
