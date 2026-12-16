import { pathToFileURL } from 'node:url'
import type { Page } from '@playwright/test'
import { compose, expect, previewPainted, test } from './session.ts'

const frame = (page:Page) => page.frameLocator('iframe[title="应用预览"],iframe[title="应用"]')
const button = (page:Page, name:string) => page.getByRole('button', { name, exact:true })
const warning = '已阻止应用在加载时改写原有数据'
async function create(page:Page) {
  await page.goto('/')
  await compose(page).fill('重开保存')
  const checked = page.waitForResponse('**/versions/*/verification')
  await button(page, '开始构建').click()
  await expect(frame(page).locator('h1')).toHaveText('测试页')
  await checked
}
async function edit(page:Page, code:string) {
  await button(page,'代码').click()
  await button(page,'main.js').click()
  await page.getByLabel('源代码').press('Control+End')
  await page.keyboard.insertText(code)
  const checked = page.waitForResponse('**/versions/*/verification')
  await button(page,'保存版本').click()
  return (await checked).json()
}
async function savedData(page:Page) {
  const url = '/api' + new URL(page.url()).pathname + '/workspace'
  return (await (await page.request.get(url)).json()).data
}

test('新版加载不能清空已保存记录，重开检查仍可检出，真实操作后可以更新', async ({ page }) => {
  await create(page)
  const app = frame(page)
  const input = app.getByLabel('待保存')
  await input.fill('旧记录')
  await input.press('Enter')
  await expect(page.getByText('数据已保存')).toBeVisible()
  const initial = await savedData(page)
  expect(initial.values).toEqual({ answer:'旧记录' })
  const writes:unknown[] = []
  page.on('request', r => {
    if (r.method() === 'PUT' && r.url().endsWith('/data')) writes.push(r.postDataJSON().values)
  })
  const report = await edit(page, `;if(output.textContent){
    output.dataset.ok = String(appStore.set("answer",""))
    output.dataset.after = appStore.get("answer","")
  }`)
  expect(report.reopen).toBe('not-retained')
  await expect(app.locator('output')).toHaveAttribute('data-ok','false')
  await expect(app.locator('output')).toHaveAttribute('data-after','旧记录')
  await expect(page.getByRole('alert').filter({ hasText:warning })).toBeVisible()
  expect(writes).toEqual([])
  expect(await savedData(page)).toEqual(initial)
  await input.fill('主动修改')
  await input.press('Enter')
  await expect(page.getByText('数据已保存')).toBeVisible()
  await expect(page.getByText(warning)).toBeHidden()
  expect(writes).toEqual([{ answer:'主动修改' }])
  await page.reload()
  await expect(app.locator('output')).toHaveText('主动修改')
  await expect(page.getByText(warning)).toBeVisible()
  expect((await savedData(page)).values).toEqual({ answer:'主动修改' })
})

test('首次初始化、同值回写和新增键正常，脚本点击、点选元素与延迟写不能改旧值', async ({ page, hasTouch, isMobile }) => {
  await create(page)
  const before = { a:0, z:[{ flag:false, note:'原文' }, null] }
  await edit(page, `;if(!appStore.get("saved",null)){
    appStore.set("saved",${JSON.stringify(before)})
  }else{
    output.dataset.same = String(appStore.set("saved",{z:[{note:"原文",flag:false},null],a:0}))
    const change = document.createElement("button")
    change.textContent = "更新"
    change.onclick = () => { output.dataset.clicked = String(appStore.set("saved",{a:1})) }
    document.body.append(change)
  }`)
  const initial = await savedData(page)
  expect(initial.values).toEqual({saved:before})
  const app = frame(page)
  const output = app.locator('output')
  await page.reload()
  await expect(output).toHaveAttribute('data-same','true')
  await expect(page.locator('.frame-warning')).toHaveCount(0)
  const update = app.getByRole('button',{name:'更新',exact:true})
  await update.evaluate(el => (el as HTMLButtonElement).click())
  await expect(output).toHaveAttribute('data-clicked','false')
  await expect(page.getByText(warning)).toBeVisible()
  const attempted = await output.evaluate(async () => {
    const store = Reflect.get(window,'appStore')
    await new Promise(resolve => setTimeout(resolve, 50))
    return [store.set('saved', []), store.set('saved',{a:0,z:[null,{note:'原文',flag:false}]}),
      store.set('extra','新增')]
  })
  expect(attempted).toEqual([false,false,true])
  await expect.poll(() => savedData(page)).toEqual({
    revision:initial.revision + 1, values:{saved:before,extra:'新增'},
  })
  await expect(page.getByText(warning)).toBeVisible()
  await button(page,'知道了').click()
  await expect(page.getByText(warning)).toBeHidden()
  await page.getByTitle('点选元素', { exact:true }).click()
  if (hasTouch) await update.tap()
  else await update.click()
  await expect(page.locator('.selection-chip span')).toContainText('button')
  if (isMobile) await button(page,'工作区').click()
  expect(await output.evaluate(() => Reflect.get(window,'appStore').set('saved',null))).toBe(false)
  if (hasTouch) await update.tap()
  else await update.click()
  await expect(output).toHaveAttribute('data-clicked','true')
  await expect.poll(async () => (await savedData(page)).values).toEqual({saved:{a:1},extra:'新增'})
})

test('下载 HTML 重开也保留本地记录，手动保存后清除提示', async ({ page, browser }, info) => {
  await create(page)
  await edit(page,';if(output.textContent) appStore.set("answer","")')
  const [download] = await Promise.all([page.waitForEvent('download'), button(page,'下载应用').click()])
  const file = info.outputPath('app.html')
  await download.saveAs(file)
  const target = await browser.newPage({
    offline:true, viewport:page.viewportSize(), isMobile:info.project.use.isMobile, hasTouch:info.project.use.hasTouch,
  })
  try {
    await target.goto(pathToFileURL(file).href)
    const app = frame(target)
    const saved = () => target.evaluate(() => JSON.parse(localStorage.getItem(localStorage.key(0)!) || '{}').answer)
    for (const value of ['上一次','新记录']) {
      await expect(app.getByLabel('待保存')).toBeVisible()
      await previewPainted(target)
      await app.getByLabel('待保存').fill(value)
      await app.getByRole('button',{name:'保存',exact:true}).click()
      await expect.poll(saved).toBe(value)
      await expect(target.getByText(warning)).toBeHidden()
      await target.reload()
      await expect(app.locator('output')).toHaveText(value)
      await expect(target.getByText(warning)).toBeVisible()
      expect(await saved()).toBe(value)
    }
  } finally { await target.close() }
})
