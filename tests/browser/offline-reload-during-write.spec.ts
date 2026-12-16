import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

const app = (page:Page) => page.frameLocator('iframe')
async function save(page:Page, value:string) {
  await app(page).getByLabel('剧名').fill(value)
  await app(page).getByText('保存').click()
}

for (const mode of ['继续保存','跨页冲突','明确失败','读取受限','原件损坏']) {
  test('离线保存期间刷新 · ' + mode, async ({ page, context }, info) => {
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
          if (appStore.set('records', records)) field.value = records.at(-1)
        }
      `,
    }
    const active = { id:'reload-test', number:1, notes:'完成', createdAt:2, verification:null,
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
    const key = 'atoms:reload-test'
    const stored = () => page.evaluate(key => localStorage.getItem(key), key)
    const field = app(page).getByLabel('剧名')
    if (mode === '明确失败') {
      await page.evaluate(() => {
        const original = Storage.prototype.setItem
        Storage.prototype.setItem = function (key, value) {
          if (this === localStorage) throw new Error()
          Reflect.apply(original, this, [key, value])
        }
      })
      await save(page, '甲')
      await expect(page.locator('#retry')).toBeEnabled()
      await page.reload()
      await expect(field).toHaveValue('')
      expect(await stored()).toBeNull()
    } else {
      const other = await context.newPage()
      await other.goto(url)
      const release = await other.evaluateHandle(key => new Promise<() => void>(ready => {
        void navigator.locks.request(key, () => new Promise<void>(resolve => ready(resolve)))
      }), key)
      const waiting = () => page.evaluate(async key =>
        (await navigator.locks.query()).pending?.some(lock => lock.name === key), key)
      await save(page, '甲')
      await expect.poll(waiting).toBe(true)
      await save(page, '乙')
      if (mode === '读取受限' || mode === '原件损坏') {
        const original = mode === '读取受限' ? '{"records":["旧"]}' : '{'
        await page.evaluate(({ key, original }) => {
          window.addEventListener('pagehide', () => localStorage.setItem(key, original))
        }, { key, original })
        if (mode === '读取受限') await page.addInitScript(() => {
          Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('', 'SecurityError') } })
        })
        await page.reload()
        await expect(page.locator('output')).toContainText('无法读取原有本地数据')
        await expect(page.locator('#retry')).toBeDisabled()
        await expect(page.locator('#backup')).toBeVisible()
        await expect(field).toHaveValue('乙')
        await release.evaluate(unlock => unlock())
        for (const records of [['甲','乙'], ['甲','乙','丙']]) {
          if (records.length === 3) await save(page, '丙')
          const backup = page.waitForEvent('download')
          await page.locator('#backup').click()
          expect(JSON.parse(await readFile(await (await backup).path(), 'utf8'))).toEqual({ records })
        }
        expect(await other.evaluate(key => localStorage.getItem(key), key)).toBe(original)
        await page.reload()
        await expect(page.locator('output')).toContainText('请保留未提交的输入')
        await expect(page.locator('#backup')).toBeHidden()
        expect(errors).toEqual([])
        return
      }
      await page.reload()
      await expect(field).toHaveValue('乙')
      await expect.poll(waiting).toBe(true)
      expect(await stored()).toBeNull()
      await expect(app(other).getByLabel('剧名')).toHaveValue('')
      const conflict = mode === '跨页冲突'
      if (conflict) await other.evaluate(key => localStorage.setItem(key, '{"records":["丙"]}'), key)
      await release.evaluate(unlock => unlock())
      if (conflict) {
        await expect(page.locator('output')).toContainText('本地数据已变更')
        await expect(page.locator('#backup')).toBeVisible()
      } else {
        await expect(page.locator('footer span')).toContainText('已保存到本地 1 次')
      }
      await page.reload()
      await expect(field).toHaveValue(conflict ? '丙' : '乙')
      expect(JSON.parse((await stored())!)).toEqual({ records:conflict ? ['丙'] : ['甲','乙'] })
      expect(await page.evaluate(key => sessionStorage.getItem('reload:' + key), key)).toBeNull()
    }
    expect(errors).toEqual([])
  })
}
