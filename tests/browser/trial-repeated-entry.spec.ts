import type { Page } from '@playwright/test'
import { expect, previewPainted } from './session.ts'
import { button, preview, test } from './manual-session.ts'

for (const title of ['品牌GEO创作工作台','社区维修站','社区活动文案台','说明书问答','陶杯验收簿','发稿清单']) {
  test(title+'空白副本连续录入后重开工作区和独立应用', async ({page, context, manualURL}) => {
    const errors:string[] = []
    context.on('console', message => { if (message.type()==='error') errors.push(message.text()) })
    context.on('weberror', event => errors.push(event.error().message))
    await page.goto(manualURL)
    await page.getByRole('button', { name:/^空白副本（\d+），试用已生成应用$/ }).click()
    await page.getByRole('dialog').getByRole('button',{name:new RegExp(title)}).click()
    await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
    await previewPainted(page)
    const app = preview(page)
    const brand = title==='品牌GEO创作工作台'
    const records = brand ? '#studio-context' : '#records'
    const save = async (selector:string) => {
      const saved = page.waitForResponse(r=>r.url().endsWith('/data') && r.request().method()==='PUT')
      await app.locator(selector).click()
      expect((await saved).status()).toBe(200)
    }
    const names = ['青松一号','白云二号']
    for (const [index,name] of names.entries()) {
      if (brand) {
        await app.locator('#start-brand').click()
        await app.locator('#brand-name').fill(name)
        await save('#brand-save')
      } else if (title==='社区维修站') {
        await app.locator('#device').fill(name)
        await app.locator('#fault').fill('无法开机')
        await save('#saveOrder')
      } else if (title==='社区活动文案台') {
        if (index) await app.locator('#new').click()
        await app.locator('#headline').fill(name)
        await app.locator('#copy').fill('欢迎参加'+name)
        await save('#save')
      } else if (title==='陶杯验收簿') {
        await app.locator('#draft').fill(name+'|295')
        await app.locator('#verified').check()
        await save('#save')
      } else if (title==='发稿清单') {
        if (index) await expect(app.locator('#title')).toHaveValue('')
        await app.locator('#title').fill(name)
        await app.locator('#date').fill('2028-01-0'+(index+1))
        await save('#save')
      } else {
        if (index) await app.locator('#next').click()
        else await app.locator('#source').fill('青松一号和白云二号均可水洗')
        await expect(app.locator('#source')).toHaveValue('青松一号和白云二号均可水洗')
        await expect(app.locator('#question')).toHaveValue('')
        await expect(app.locator('#draft')).toHaveValue('')
        await app.locator('#question').fill(name+'能水洗吗')
        await app.locator('#manual').click()
        await app.locator('#draft').fill(name+'可以水洗')
        continue
      }
      await expect(app.locator(records)).toContainText(name)
    }
    const verify = async (target:Page) => {
      const reopened = preview(target)
      if (title==='说明书问答') {
        for (const field of ['#source','#question','#draft']) await expect(reopened.locator(field)).toHaveValue('')
      } else {
        for (const name of names) await expect(reopened.locator(records)).toContainText(name)
      }
    }
    await page.reload()
    await verify(page)
    const [alone] = await Promise.all([page.waitForEvent('popup'),page.getByRole('link',{name:'在新标签页打开当前应用'}).click()])
    await verify(alone)
    expect(errors).toEqual([])
  })
}
