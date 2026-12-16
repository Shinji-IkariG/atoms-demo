import { waitForAppSurface } from './app-surface.ts'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

const app = (page:Page) => page.frameLocator('iframe')
async function save(page:Page, value:string) {
  const field = app(page).getByLabel('剧名')
  const submit = app(page).getByRole('button', { name:'保存', exact:true })
  await page.bringToFront()
  await field.fill(value)
  await waitForAppSurface(submit)
  await submit.click()
  await expect(field).toHaveValue('')
}

for (const mode of ['加锁顺序写入','无锁顺序写入','加锁并发写入','损坏数据','读取失败']) {
  test('同一离线文件保护本地记录 · ' + mode, async ({ page, context }, info) => {
    const id = '11111111-1111-4111-8111-111111111111'
    const files = {
      html:'<input aria-label="剧名"><button>保存</button>',
      css:'',
      js:`
        const field = document.querySelector('input')
        const save = document.querySelector('button')
        const records = appStore.get('records', [])
        field.value = records.at(-1) || ''
        save.onclick = () => {
          records.push(field.value)
          if (appStore.set('records', records)) field.value = ''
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
    if (mode === '无锁顺序写入') {
      await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value:undefined }))
    }
    await page.goto(url)
    const other = await context.newPage()
    const stored = () => page.evaluate(() => localStorage.getItem('atoms:ack'))
    if (mode === '损坏数据' || mode === '读取失败') {
      const original = mode === '损坏数据' ? '{' : '{"records":["原件"]}'
      await page.evaluate(raw => localStorage.setItem('atoms:ack', raw), original)
      if (mode === '读取失败') await other.addInitScript(() => {
        const get = Storage.prototype.getItem
        Storage.prototype.getItem = () => {
          Storage.prototype.getItem = get
          throw new Error()
        }
      })
      await other.goto(url)
      await expect(other.locator('output')).toContainText('无法读取')
      await expect(other.locator('output')).not.toContainText('下载')
      await expect(other.getByRole('button', { name:'下载 JSON 备份' })).toBeHidden()
      await save(other, '新记录')
      await expect(other.locator('output')).toContainText('下载本页记录再刷新')
      await expect(other.getByRole('button', { name:'下载 JSON 备份' })).toBeVisible()
      expect(await stored()).toBe(original)
    } else {
      await other.goto(url)
      await expect(app(other).getByLabel('剧名')).toHaveValue('')
      const receipt = page.locator('footer span')
      if (mode === '加锁并发写入') {
        const release = await page.evaluateHandle(() => new Promise<() => void>(ready => {
          void navigator.locks.request('atoms:ack', () => new Promise<void>(resolve => ready(resolve)))
        }))
        const waiting = () => page.evaluate(async () => (await navigator.locks.query()).pending?.length)
        await save(page, '甲')
        await expect.poll(waiting).toBe(1)
        await save(other, '乙')
        await expect.poll(waiting).toBe(2)
        await release.evaluate(unlock => unlock())
      } else {
        await save(page, '甲')
        await expect(receipt).toContainText('已保存')
        await expect(other.locator('output')).toContainText('刷新核对')
        await expect(other.locator('output')).not.toContainText('下载')
        await save(other, '乙')
      }
      await expect(receipt).toContainText('已保存')
      await expect(other.locator('output')).toContainText('已变更')
      expect(JSON.parse((await stored())!)).toEqual({ records:['甲'] })
      // Returning to the initial raw value must not clear an observed conflict.
      await page.evaluate(() => localStorage.removeItem('atoms:ack'))
      await save(other, '丙')
      const backup = other.getByRole('button', { name:'下载 JSON 备份' })
      await expect(backup).toBeInViewport()
      const pending = other.waitForEvent('download')
      await backup.click()
      expect(JSON.parse(await readFile(await (await pending).path(), 'utf8'))).toEqual({ records:['乙','丙'] })
      expect(await stored()).toBeNull()
      await expect(other.locator('output')).toContainText('下载本页记录再刷新')
      await expect(other.locator('footer span')).toBeEmpty()
      const dialogs:string[] = []
      other.on('dialog', async dialog => {
        dialogs.push(dialog.type())
        await dialog.dismiss()
      })
      await other.evaluate(() => location.reload())
      await expect.poll(() => dialogs).toEqual(['beforeunload'])
      await expect(backup).toBeVisible()
    }
    expect(errors).toEqual([])
  })
}
