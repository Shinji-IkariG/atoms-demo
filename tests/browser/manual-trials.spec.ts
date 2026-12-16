import type { Page } from '@playwright/test'
import { serve } from '../../server/http.ts'
import { provider } from '../../server/provider.ts'
import { isolated } from '../support/db.ts'
import { compose, expect, previewPainted, test as base } from './session.ts'

// Exercise the production sandbox and disabled provider, not a simulated health response.
const test = base.extend<{ manualURL:string }>({
  manualURL: async ({ page }, use) => {
    const db = await isolated()
    const close = await serve(db.store,provider('disabled'),'127.0.0.1',0,false,{trials:true})
    const attempts:string[] = []
    page.on('request',req => {
      if (req.method() === 'POST' && /\/(jobs|content)$/.test(req.url())) attempts.push(req.url())
    })
    try {
      await use('http://127.0.0.1:' + close.port)
      expect(attempts).toEqual([])
    } finally {
      await page.close()
      await close()
      await db.drop(true)
    }
  },
})

const button = (page:Page,name:string) => page.getByRole('button',{name,exact:true})
const preview = (page:Page) => page.frameLocator('iframe[title="应用预览"]')
const manual = async (page:Page,title:string) => {
  await button(page,'体验'+title).click()
  await expect(button(page,'保存为项目')).toBeEnabled()
  const app = page.frameLocator('iframe[title="体验应用"]')
  await previewPainted(page)
  const modal = page.locator('.live-trial')
  await expect(modal.locator('footer')).not.toContainText('逐次确认')
  expect(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
  expect(await app.locator('body').evaluate(()=>Reflect.get(window,'appAI').available)).toBe(false)
  return app
}

test('免账号体验三款应用，原需求追加到首页后仅保存草稿',async({page,manualURL,isMobile})=>{
  if (isMobile) await page.setViewportSize({width:320,height:568})
  const writes:string[] = []
  page.on('request',r=>{ if(r.method()!=='GET') writes.push(new URL(r.url()).pathname) })
  await page.goto(manualURL)
  await expect(page.locator('.connection-warning')).toContainText('AI 生成未启用')
  if (isMobile) await page.getByTitle('打开菜单').click()
  await page.getByTitle('使用帮助').click()
  const help = page.getByRole('dialog',{name:'使用帮助'})
  await expect(help).toContainText('当前工作区未启用 AI 生成')
  await expect(help).not.toContainText('一键「批准并构建」')
  await help.getByRole('button',{name:'关闭'}).click()
  if (isMobile) await page.getByTitle('关闭菜单').click()
  await compose(page).fill('保留我的想法')
  await expect(button(page,'先看方案')).toHaveCount(0)
  await expect(button(page,'开始构建')).toHaveCount(0)
  await expect(button(page,'创建草稿').getByText('存为草稿')).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  await button(page,'验收标准').click()
  await expect(compose(page)).toHaveValue('保留我的想法\n验收标准：')
  await compose(page).fill('保留我的想法')
  await compose(page).press('Control+Enter')
  const repair = await manual(page,'社区维修站')
  await expect(repair.locator('body')).toContainText('西厅投影幕')
  await button(page,'关闭体验').click()
  const cups = await manual(page,'陶杯验收簿')
  await expect(cups.locator('#preview')).toContainText('不合格 1')
  await expect(cups.locator('body')).not.toContainText('可开启 AI')
  await button(page,'关闭体验').click()
  const editorial = await manual(page,'品牌 GEO 工作台')
  await expect(editorial.locator('#studio-context')).toHaveValue('b1')
  await expect(editorial.locator('body')).not.toContainText('逐次确认使用 AI')
  await button(page,'需求与方案').click()
  await expect(page.locator('.trial-design')).toContainText('仅支持手动操作')
  const prompt = await page.locator('.trial-design blockquote').innerText()
  await previewPainted(page)
  await button(page,'追加到首页草稿').click()
  await expect(compose(page)).toHaveValue('保留我的想法\n'+prompt)
  await page.reload()
  await expect(compose(page)).toHaveValue('保留我的想法\n'+prompt)
  expect(writes).toEqual([])
  await button(page,'创建草稿').click()
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
  expect(writes).toEqual(['/api/projects'])
})

test('免账号体验可携带已核对的陶杯记录，保存后应用内 AI 仍关闭',async({page,manualURL})=>{
  await page.goto(manualURL)
  const app = await manual(page,'陶杯验收簿')
  await app.locator('#draft').fill('试用杯|299')
  await app.locator('#verified').check()
  await app.locator('#save').click()
  await expect(app.locator('#records')).toContainText('试用杯')
  await button(page,'保存为项目').click()
  await expect(page.getByRole('alertdialog')).toContainText('仍仅支持手动操作')
  await previewPainted(page)
  await button(page,'创建并打开').click()
  await expect(preview(page).locator('#records')).toContainText('试用杯')
  await page.reload()
  await expect(preview(page).locator('#records')).toContainText('试用杯')
  expect(await preview(page).locator('body').evaluate(()=>Reflect.get(window,'appAI').available)).toBe(false)
})

for (const [title, target, text] of [
  ['品牌GEO创作工作台','#active-brand-name','手作工坊'],
  ['社区维修站','#records','石膏搅拌机'],
  ['社区活动文案台','#records','亲子陶艺体验'],
  ['说明书问答','#source',''],
  ['陶杯验收簿','#records','青瓷二号'],
  ['发稿清单','#records','周末体验课'],
] as const) {
  test('免账号副本手动操作与重开 · '+title,async({page,manualURL,isMobile})=>{
    if (isMobile) await page.setViewportSize({width:320,height:650})
    await page.goto(manualURL)
    await button(page,'试用已生成应用').click()
    const dialog = page.getByRole('dialog',{name:'试用已生成应用'})
    await expect(dialog.locator('.quick-choice')).toHaveCount(6)
    await expect(dialog).toContainText('应用内 AI 均未启用')
    await expect(dialog).toContainText('仅保留在当前页面')
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
    await dialog.getByRole('button',{name:new RegExp(title)}).click()
    await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
    const app = preview(page)
    await expect(app.locator('body')).toContainText(title)
    await previewPainted(page)
    expect(await app.locator('body').evaluate(()=>Reflect.get(window,'appAI').available)).toBe(false)
    const save = async (selector:string) => {
      const saved = page.waitForResponse(r=>r.url().endsWith('/data') && r.request().method()==='PUT')
      await app.locator(selector).click()
      expect((await saved).status()).toBe(200)
    }
    if (title==='说明书问答') {
      await app.locator('#source').fill('使用完毕请清洗')
      await app.locator('#question').fill('用完怎么办')
      await app.locator('#ask').click()
      await expect(app.locator('#status')).toContainText('当前无法使用智能问答')
      await app.locator('#manual').click()
      await app.locator('#draft').fill('请清洗')
    } else if (title==='社区活动文案台') {
      await app.locator('#headline').fill(text)
      await app.locator('#copy').fill('欢迎前来体验！')
      await save('#save')
    } else if (title==='品牌GEO创作工作台') {
      await app.locator('#start-brand').click()
      await app.locator('#brand-name').fill(text)
      await save('#brand-save')
    } else if (title==='社区维修站') {
      await app.locator('#device').fill(text)
      await app.locator('#fault').fill('无法启动')
      await save('#saveOrder')
    } else if (title==='陶杯验收簿') {
      await app.locator('#draft').fill(text+'|295')
      await app.locator('#verified').check()
      await save('#save')
    } else {
      await app.locator('#title').fill(text)
      await app.locator('#date').fill('2028-01-03')
      await save('#save')
    }
    await page.reload()
    if (title==='说明书问答') {
      await expect(app.locator('#source')).toHaveValue('')
      await expect(app.locator('#question')).toHaveValue('')
      await expect(app.locator('#draft')).toHaveValue('')
    } else await expect(app.locator(target)).toContainText(text)
  })
}

base('服务模式忽略与提供方不符的示例标志',async({page})=>{
  await page.route('**/api/health',route=>route.fulfill({
    json:{provider:'service',generation:true,availability:'ready',trials:true},
  }))
  await page.goto('/')
  await compose(page).fill('手写需求')
  await expect(button(page,'先看方案')).toBeEnabled()
  await expect(button(page,'试用已生成应用')).toHaveCount(0)
  await expect(page.locator('.trial-card')).toHaveCount(0)
})
