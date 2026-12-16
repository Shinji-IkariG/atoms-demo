import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'

test('离线写入失败可下载最新有效数据，拒绝超限记录，恢复后关闭备份入口', async ({ page, context }, info) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const files = {
    html:'<input aria-label="剧名"><button>保存</button><button>超限</button><p></p>',
    css:'',
    js:`
      const field = document.querySelector('input')
      const [save, large] = document.querySelectorAll('button')
      const records = appStore.get('records', [])
      field.value = records.at(-1) || ''
      save.onclick = () => {
        records.push(field.value)
        if (appStore.set('records', records)) field.value = ''
      }
      large.onclick = () => {
        if (!appStore.set('records', ['x'.repeat(100001)])) document.querySelector('p').textContent = '拒绝'
      }
    `,
  }
  const active = { id:'ack', number:1, notes:'完成', createdAt:2, verification:null,
    files, scenario:null, previousScenario:null }
  const project = { id, title:'剧场', prompt:'剧场', revision:1, activeId:active.id,
    activeNumber:1, createdAt:1, updatedAt:2 }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[], active, versions:[active], data:{ revision:0, values:{ records:['线上记录'] } },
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
  const field = app.getByLabel('剧名')
  const backup = page.getByRole('button', { name:'下载 JSON 备份' })
  const output = page.locator('output')
  const save = async (title:string) => {
    await field.fill(title)
    await app.getByText('保存').click()
    await expect(field).toHaveValue('')
  }
  await expect(backup).toBeHidden()
  await save('春日')
  await expect(page.locator('footer span')).toHaveText('本次打开已保存到本地 1 次')
  const restore = await page.evaluateHandle(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = () => { throw new DOMException('denied', 'SecurityError') }
    return () => { Storage.prototype.setItem = original }
  })
  const downloads:string[] = []
  page.on('download', file => downloads.push(file.suggestedFilename()))
  await save('夏日')
  await expect(output).toHaveText('此浏览器无法保存本地数据')
  await expect(backup).toBeInViewport()
  await save('秋日')
  await app.getByText('超限').click()
  await expect(app.locator('p')).toHaveText('拒绝')
  await expect(output).toHaveText('数据超过 100 KB')
  expect(downloads).toEqual([])
  const pending = page.waitForEvent('download')
  await backup.click()
  const file = await pending
  expect(file.suggestedFilename()).toMatch(/\.json$/)
  expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual({ records:['春日','夏日','秋日'] })
  await expect(backup).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await restore.evaluate(reset => reset())
  await save('冬日')
  await expect(backup).toBeHidden()
  await expect(output).toBeEmpty()
  await expect(page.locator('footer span')).toHaveText('本次打开已保存到本地 2 次')
  await page.reload()
  await expect(field).toHaveValue('冬日')
  expect(errors).toEqual([])
})
