import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'

test('离线表单取消刷新保留草稿，写入失败仍保护，保存后和搜索时直接刷新', async ({ page, context }, info) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const files = {
    html:'<form><input type="search" aria-label="搜索"><input aria-label="标题"><button>保存</button></form><input role="searchbox" aria-label="筛选"><input name="query" aria-label="备注">',
    css:'',
    js:`
      const field = document.querySelectorAll('input')[1]
      field.value = appStore.get('title', '')
      field.form.onsubmit = event => {
        event.preventDefault()
        appStore.set('title', field.value)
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
  const title = app.getByLabel('标题')
  const receipt = page.locator('footer span')
  async function searchAndClear() {
    for (const label of ['搜索', '筛选']) {
      const field = app.getByLabel(label)
      await field.fill('春')
      await field.clear()
    }
  }
  const dialogs:string[] = []
  page.on('dialog', async dialog => {
    dialogs.push(dialog.type())
    await dialog.dismiss()
  })
  await title.click()
  await page.reload()
  await app.getByLabel('搜索').fill('春')
  await expect(receipt).toHaveText('离线副本 · 数据仅存于此浏览器')
  await page.reload()
  await expect(app.getByLabel('搜索')).toHaveValue('')
  expect(dialogs).toEqual([])

  await title.click()
  await title.fill('春日')
  await expect(receipt).toHaveText('本地保存待确认')
  await searchAndClear()
  await expect(receipt).toHaveText('本地保存待确认')
  await page.evaluate(() => location.reload())
  await expect.poll(() => dialogs).toEqual(['beforeunload'])
  await expect(title).toHaveValue('春日')
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      Storage.prototype.setItem = set
      throw new DOMException('quota', 'QuotaExceededError')
    }
  })
  await app.getByText('保存').click()
  await expect(page.locator('output')).toHaveText('此浏览器无法保存本地数据')
  await searchAndClear()
  await expect(page.locator('output')).toHaveText('此浏览器无法保存本地数据')
  await expect(receipt).toBeEmpty()
  await page.evaluate(() => location.reload())
  await expect.poll(() => dialogs).toEqual(['beforeunload', 'beforeunload'])
  await expect(title).toHaveValue('春日')
  await app.getByText('保存').click()
  await expect(receipt).toHaveText('本次打开已保存到本地 1 次')
  await expect.poll(() => page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable:true })))).toBe(true)
  await page.reload()
  await expect(title).toHaveValue('春日')
  expect(dialogs).toEqual(['beforeunload', 'beforeunload'])
  await app.getByLabel('搜索').fill('日')
  await title.fill('夏日')
  await app.getByText('保存').click()
  await expect(receipt).toHaveText('本次打开已保存到本地 1 次')
  await expect.poll(() => page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable:true })))).toBe(true)
  await searchAndClear()
  await expect(receipt).toHaveText('本次打开已保存到本地 1 次')
  await expect(page.locator('#edit-note')).toBeEmpty()
  await app.getByLabel('备注').fill('普通输入')
  await expect(receipt).toHaveText('本地保存待确认')
  await page.reload()
  await expect(title).toHaveValue('夏日')
  expect(dialogs).toEqual(['beforeunload', 'beforeunload'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(errors).toEqual([])
})
