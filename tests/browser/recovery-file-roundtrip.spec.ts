import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'

for (const mode of ['无历史', '读取失败', '已有记录']) {
  test(`离线保存受阻时逐次下载并恢复最新记录（${mode}）`, async ({ page, context }, info) => {
    const id = '11111111-1111-4111-8111-111111111111'
    const files = {
      html:'<form><input aria-label="标题"><button type="button">保存</button><button type="reset">放弃</button></form>',
      css:'',
      js:`
        const field = document.querySelector('input')
        field.value = appStore.get('title', '')
        document.querySelector('button').onclick = () => {
          appStore.set('title', field.value)
          appStore.set('length', field.value.length)
        }
      `,
    }
    const active = { id:'roundtrip', number:1, notes:'完成', createdAt:2, verification:null,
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
    const key = 'atoms:' + active.id
    const other = JSON.stringify({ title:'其他项目', extra:true })
    const seed = await page.addInitScript(({ mode, key, other }) => {
      if (location.protocol !== 'file:' || window !== top) return
      localStorage.setItem('atoms:other', other)
      if (mode !== '无历史') localStorage.setItem(key, JSON.stringify({ title:'原记录' }))
      if (mode === '读取失败') {
        const set = Storage.prototype.setItem
        let attempts = 0
        Storage.prototype.setItem = function (name, value) {
          if (name === key) document.documentElement.dataset.attempts = String(++attempts)
          return set.call(this, name, value)
        }
        const get = Storage.prototype.getItem
        Storage.prototype.getItem = function (name) {
          if (name === key) {
            document.documentElement.dataset.readFailed = 'true'
            throw new DOMException('denied', 'SecurityError')
          }
          return get.call(this, name)
        }
      }
    }, { mode, key, other })
    await page.goto(url)
    await seed.dispose()
    const app = page.frameLocator('iframe')
    const field = app.getByLabel('标题')
    const ready = async (title:string) => {
      await expect(field).toHaveValue(title)
      await field.evaluate(() => new Promise<void>(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    }
    const save = async (title:string) => {
      await field.fill(title)
      await app.getByText('保存').click()
    }
    const receipt = page.locator('footer span')
    const backup = page.getByRole('button', { name:'下载 JSON 备份' })
    const output = page.locator('output')
    const blocked = mode === '读取失败'
    const retry = page.getByRole('button', { name:'重试最近一次保存' })
    await ready(mode === '已有记录' ? '原记录' : '')
    if (blocked) await expect(page.locator('html')).toHaveAttribute('data-read-failed', 'true')
    const warm = mode === '已有记录'
    if (warm) {
      await save('已写入')
      await expect(receipt).toHaveText('本次打开已保存到本地 2 次')
    }
    await expect(backup).toBeHidden()
    const stored = () => page.evaluate(key => localStorage[key] ?? null, key)
    const before = await stored()
    if (blocked) expect(before).toBe(JSON.stringify({ title:'原记录' }))
    const quota = blocked ? null : await page.evaluateHandle(key => {
      const set = Storage.prototype.setItem
      let failures = 0
      Storage.prototype.setItem = function (name, value) {
        if (name !== key) return set.call(this, name, value)
        failures++
        throw new DOMException('quota', 'QuotaExceededError')
      }
      return { count:() => failures, restore:() => { Storage.prototype.setItem = set } }
    }, key)
    const checkDownload = async (title:string) => {
      await expect(output).toHaveText(blocked
        ? '无法读取原有本地数据，已停止保存。请先下载本页记录再刷新。'
        : '此浏览器无法保存本地数据')
      await expect(receipt).toBeEmpty()
      await expect(backup).toBeInViewport()
      const pending = page.waitForEvent('download')
      await backup.click()
      const file = await pending
      expect(file.suggestedFilename()).toMatch(/\.json$/)
      const snapshot = JSON.parse(await readFile(await file.path(), 'utf8'))
      expect(snapshot).toEqual({ title, length:title.length })
      if (blocked) {
        await expect(retry).toBeVisible()
        await expect(retry).toBeDisabled()
        expect(await page.locator('html').getAttribute('data-attempts')).toBeNull()
        expect(await stored()).toBe(before)
      }
      return snapshot
    }
    const titles = ['春', '夏夜', '秋日雨', '冬日初雪']
    for (const [index, title] of titles.entries()) {
      await save(title)
      if (quota) await expect.poll(() => quota.evaluate(state => state.count())).toBe(2 * (index + 1))
      await checkDownload(title)
    }
    await field.fill('丢弃的草稿')
    await app.getByText('放弃').click()
    await expect(field).toHaveValue('')
    const latest = titles.at(-1)!
    const recovered = await checkDownload(latest)
    expect(await stored()).toBe(before)
    if (quota) {
      expect(await quota.evaluate(state => state.count())).toBe(2 * titles.length)
      await quota.evaluate(state => state.restore())
    } else {
      // The one-time read denial expires on reload.
      page.once('dialog', dialog => dialog.accept())
      await page.reload()
      await ready('原记录')
      expect(await stored()).toBe(before)
      await expect(backup).toBeHidden()
      await expect(output).toBeEmpty()
    }
    await save(recovered.title)
    await expect(receipt).toHaveText(`本次打开已保存到本地 ${warm ? 4 : 2} 次`)
    await expect(backup).toBeHidden()
    await expect(output).toBeEmpty()
    await page.reload()
    await expect(field).toHaveValue(latest)
    expect(JSON.parse((await stored())!)).toEqual(recovered)
    await expect(backup).toBeHidden()
    expect(await page.evaluate(() => localStorage.getItem('atoms:other'))).toBe(other)
    expect(errors).toEqual([])
  })
}
