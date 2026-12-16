import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'

test('离线非表单写入失败后下载备份仍拦截刷新，重试成功后解除保护', async ({ page, context }, info) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const files = {
    html:'<input aria-label="标题"><button type="button">保存</button>',
    css:'',
    js:`
      const field = document.querySelector('input')
      field.value = appStore.get('title', '')
      document.querySelector('button').onclick = () => appStore.set('title', field.value)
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
  const dialogs:string[] = []
  page.on('dialog', async dialog => {
    dialogs.push(dialog.type())
    await dialog.dismiss()
  })
  const save = app.getByRole('button', { name:'保存' })
  const backup = page.getByRole('button', { name:'下载 JSON 备份' })
  await title.fill('春日')
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      Storage.prototype.setItem = set
      throw new DOMException('quota', 'QuotaExceededError')
    }
  })
  await save.click()
  await expect(backup).toBeInViewport()
  await expect(page.locator('output')).toHaveText('此浏览器无法保存本地数据')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.evaluate(() => location.reload())
  await expect.poll(() => dialogs).toEqual(['beforeunload'])
  await expect(title).toHaveValue('春日')

  const json = page.waitForEvent('download')
  await backup.click()
  expect(await (await json).failure()).toBeNull()
  await expect(backup).toBeVisible()
  await page.evaluate(() => location.reload())
  await expect.poll(() => dialogs).toEqual(['beforeunload', 'beforeunload'])

  await save.click()
  await expect(receipt).toHaveText('本次打开已保存到本地 1 次')
  await expect(backup).toBeHidden()
  await page.reload()
  await expect(title).toHaveValue('春日')
  expect(dialogs).toEqual(['beforeunload', 'beforeunload'])
  expect(errors).toEqual([])
})
