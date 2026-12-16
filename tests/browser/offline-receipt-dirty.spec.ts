import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'
import { previewPainted } from './session.ts'

test('离线放弃编辑后保留输入提示和成功写入次数', async ({ page, context, isMobile }, info) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const files = {
    html:'<button id="edit">编辑</button><form hidden><input aria-label="剧名"><button type="button">保存</button><button type="button">放弃</button></form>',
    css:'',
    js:`
      const field = document.querySelector('input')
      const [edit, save, discard] = document.querySelectorAll('button')
      edit.onclick = () => {
        field.value = appStore.get('title', '')
        field.form.hidden = false
      }
      save.onclick = () => appStore.set('title', field.value)
      discard.onclick = () => {
        field.form.reset()
        field.form.hidden = true
      }
    `,
  }
  const active = { id:'dirty', number:1, notes:'完成', createdAt:2, verification:null,
    files, scenario:null, previousScenario:null }
  const project = { id, title:'剧场', prompt:'剧场', revision:1, activeId:active.id,
    activeNumber:1, createdAt:1, updatedAt:2 }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[], active, versions:[active], data:{ revision:0, values:{} },
  } }))
  await page.route('**/versions/*/verification', route => route.fulfill({ json:{ ...route.request().postDataJSON(), at:Date.now() } }))
  await page.goto('/projects/' + id)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name:'下载应用' }).click()
  const path = info.outputPath('offline.html')
  await (await download).saveAs(path)
  const url = pathToFileURL(path).href
  const errors:string[] = []
  context.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  context.on('weberror', event => errors.push(event.error().message))
  await context.setOffline(true)
  await page.goto(url)
  const app = page.frameLocator('iframe')
  const receipt = page.locator('footer span').and(page.getByRole('status'))
  const output = page.locator('output')
  await expect(receipt).toHaveText('离线副本 · 数据仅存于此浏览器')
  const note = page.locator('#edit-note')
  const edit = app.getByRole('button', { name:'编辑' })
  const title = app.getByLabel('剧名')
  async function openEditor() {
    await expect(edit).toBeVisible()
    await previewPainted(page)
    if (isMobile) await edit.tap()
    else await edit.press('Enter')
    await expect(title).toBeVisible()
  }
  const save = app.getByText('保存')
  await openEditor()
  await title.fill('春日')
  await expect(receipt).toHaveText('本地保存待确认')
  await expect(note).toContainText('成功写入本地 0 次')
  await save.click()
  await expect(receipt).toHaveText('本次打开已保存到本地 1 次')
  await expect(note).toBeEmpty()
  await openEditor()
  await title.fill('秋日')
  await app.getByText('放弃').click()
  await expect(title).toBeHidden()
  await expect(receipt).toHaveText('本地保存待确认')
  await expect(note).toHaveText('本次打开已成功写入本地 1 次。最近的输入尚未确认保存，若已主动放弃，可忽略此提示。')
  await expect(note).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await openEditor()
  await expect(title).toHaveValue('春日')
  await title.fill('冬日')
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('quota', 'QuotaExceededError') }
  })
  await save.click()
  await expect(output).toHaveText('此浏览器无法保存本地数据')
  await expect(receipt).toBeEmpty()
  await expect(note).toBeEmpty()
  await page.reload()
  await openEditor()
  await expect(title).toHaveValue('春日')
  await expect(receipt).toHaveText('离线副本 · 数据仅存于此浏览器')
  await expect(note).toBeEmpty()
  expect(errors).toEqual([])
})
