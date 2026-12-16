import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import type { SourceFiles, Workspace } from '../../shared/contracts.ts'
import { compose, expect, test } from './session.ts'

const privateValue = 'private-answer-仅用户可见'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function checkDownload(page: Page, files: SourceFiles, draft: boolean) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page, draft ? '下载草稿 ZIP' : '下载源码 ZIP').click(),
  ])
  expect(download.suggestedFilename()).toMatch(draft ? /-v1-draft-source\.zip$/ : /-v1-source\.zip$/)
  const zip = await readFile(await download.path())
  expect(zip.includes('private-answer-')).toBe(false)

  // The exporter stores UTF-8 entries without compression. Read them without extracting to disk.
  const end = zip.length - 22
  expect(zip.readUInt32LE(end)).toBe(0x06054b50)
  expect(zip.readUInt16LE(end + 10)).toBe(4)
  const entries = new Map<string, string>()
  const utf8 = new TextDecoder('utf-8', { fatal: true })
  let offset = 0
  for (let i = 0; i < 4; i++) {
    expect(zip.readUInt32LE(offset)).toBe(0x04034b50)
    expect(zip.readUInt16LE(offset + 8)).toBe(0)
    const nameStart = offset + 30
    const nameEnd = nameStart + zip.readUInt16LE(offset + 26)
    const start = nameEnd + zip.readUInt16LE(offset + 28)
    offset = start + zip.readUInt32LE(offset + 18)
    entries.set(utf8.decode(zip.subarray(nameStart, nameEnd)), utf8.decode(zip.subarray(start, offset)))
  }
  expect(offset).toBe(zip.readUInt32LE(end + 16))
  expect(Object.fromEntries(entries)).toEqual({
    'index.html': files.html,
    'style.css': files.css,
    'main.js': files.js,
    'README.txt': expect.stringContaining('预览片段'),
  })
}

test('当前版本和未保存草稿分别下载 UTF-8 源码 ZIP，均不包含应用数据', async ({ page }) => {
  await page.goto('/')
  await compose(page).fill('数据保存回归')
  await button(page, '开始构建').click()
  const app = page.frameLocator('iframe[title="应用预览"]')
  await app.getByLabel('待保存').fill(privateValue)
  await app.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('数据已保存')).toBeVisible()

  const url = '/api' + new URL(page.url()).pathname + '/workspace'
  const workspace: Workspace = await (await page.request.get(url)).json()
  expect(workspace.data.values.answer).toBe(privateValue)
  const files = workspace.active!.files
  await button(page, '代码').click()
  await checkDownload(page, files, false)

  const addition = '<p>未保存的草稿 🌱</p>'
  await page.getByLabel('源代码').press('Control+End')
  await page.keyboard.insertText(addition)
  await checkDownload(page, { ...files, html: files.html + addition }, true)
  await expect(button(page, '保存版本')).toBeEnabled()
})
