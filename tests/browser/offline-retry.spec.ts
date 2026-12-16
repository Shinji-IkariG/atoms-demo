import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'

test('离线重试仅写最近原始快照一次，旧标签冲突只允许另存', async ({ page, context }, info) => {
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
  const retry = page.getByRole('button', { name:'重试最近一次保存' })
  const control = await page.evaluateHandle(() => {
    const original = Storage.prototype.setItem
    const attempts:string[] = []
    let blocked = true
    Storage.prototype.setItem = function(key, value) {
      attempts.push(value)
      if (blocked) throw new DOMException('quota', 'QuotaExceededError')
      original.call(this, key, value)
    }
    return { attempts, block(value:boolean) { blocked=value } }
  })
  await save('夏日')
  await expect(retry).toBeInViewport()
  await retry.click()
  await save('秋日')
  const latest = JSON.stringify({records:['春日','夏日','秋日']})
  await expect.poll(() => control.evaluate(c => c.attempts.length)).toBe(3)
  await control.evaluate(c => c.block(false))
  await field.fill("尚未提交")
  await retry.evaluate(node => { if (node instanceof HTMLButtonElement) { node.click(); node.click() } })
  await expect(page.locator('footer span')).toHaveText('本次打开已保存到本地 2 次')
  await expect(backup).toBeHidden()
  await expect(field).toHaveValue('尚未提交')
  await expect(page.locator('#edit-note')).toContainText('最近的输入尚未确认保存')
  const first = JSON.stringify({records:['春日','夏日']})
  expect(await control.evaluate(c => c.attempts)).toEqual([first,first,latest,latest])
  expect(await page.evaluate(() => localStorage.getItem('atoms:ack'))).toBe(latest)
  const other = await context.newPage()
  await other.goto(url)
  await expect(other.frameLocator('iframe').getByLabel('剧名')).toHaveValue('秋日')
  await control.evaluate(c => c.block(true))
  await save('冬日')
  await expect(retry).toBeEnabled()
  await app.getByText('超限').click()
  await expect(output).toHaveText('数据超过 100 KB')
  await retry.click()
  await expect(retry).toBeEnabled()
  await expect(output).toHaveText('数据超过 100 KB')
  await control.evaluate(c => c.block(false))
  await other.frameLocator('iframe').getByLabel('剧名').fill('新记录')
  await other.frameLocator('iframe').getByText('保存').click()
  await expect(other.locator('footer span')).toContainText('1 次')
  await page.bringToFront()
  await expect(retry).toBeDisabled()
  await expect(output).toContainText('已变更')
  await expect(backup).toBeInViewport()
  const [file] = await Promise.all([page.waitForEvent('download'),backup.click()])
  expect(JSON.parse(await readFile(await file.path(),'utf8'))).toEqual({records:['春日','夏日','秋日','冬日']})
  await save('旧页追加')
  expect(await control.evaluate(c => c.attempts.length)).toBe(6)
  expect(await page.evaluate(() => localStorage.getItem('atoms:ack'))).toBe(JSON.stringify({records:['春日','夏日','秋日','新记录']}))
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.evaluate(() => localStorage.removeItem('atoms:ack'))
  await expect(other.locator('footer span')).toBeEmpty()
  await expect(other.locator('output')).toContainText('已变更')
  expect(errors).toEqual([])
})
