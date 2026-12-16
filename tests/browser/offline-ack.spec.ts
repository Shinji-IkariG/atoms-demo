import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'

test('导出宿主仅确认成功的本地写入，连续保存后立即刷新并重开', async ({ page, context }, info) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const files = {
    html:'<input aria-label="剧名"><button>保存</button><button>连续保存</button><button>超限</button><p></p>',
    css:'',
    js:`
      const field = document.querySelector('input')
      field.value = appStore.get('title', '')
      const [save, burst, large] = document.querySelectorAll('button')
      save.onclick = () => {
        if (appStore.set('title', field.value)) document.querySelector('p').textContent = '已提交'
      }
      burst.onclick = () => {
        for (let i=1; i<=50; i++) appStore.set('title', field.value + i)
      }
      large.onclick = () => appStore.set('title', 'x'.repeat(100001))
    `,
  }
  const active = { id:'ack', number:1, notes:'完成', createdAt:2, verification:null,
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
  await app.getByLabel('剧名').fill('春日')
  await expect(receipt).toHaveText('本地保存待确认')
  await app.getByText('保存', { exact:true }).click()
  await expect(receipt).toHaveText('本次打开已保存到本地 1 次')
  await app.getByLabel('剧名').fill('秋日')
  await expect(receipt).toHaveText('本地保存待确认')
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('quota', 'QuotaExceededError') }
  })
  await app.getByText('保存', { exact:true }).click()
  await expect(output).toHaveText('此浏览器无法保存本地数据')
  await expect(page.locator('footer span')).toBeEmpty()
  await page.reload()
  await expect(app.getByLabel('剧名')).toHaveValue('春日')
  await app.getByText('超限').click()
  await expect(output).toHaveText('数据超过 100 KB')
  await app.getByText('连续保存').click()
  await expect(receipt).toHaveText('本次打开已保存到本地 50 次')
  await page.reload()
  await expect(app.getByLabel('剧名')).toHaveValue('春日50')
  await expect(output).toBeEmpty()
  await expect(receipt).toHaveText('离线副本 · 数据仅存于此浏览器')
  await expect(receipt).toBeInViewport()
  expect(await page.evaluate(() => document.querySelector('iframe')!.getBoundingClientRect().bottom <=
    document.querySelector('footer')!.getBoundingClientRect().top && document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.close()
  const reopened = await context.newPage()
  await reopened.goto(url)
  await expect(reopened.frameLocator('iframe').getByLabel('剧名')).toHaveValue('春日50')
  expect(errors).toEqual([])
})
