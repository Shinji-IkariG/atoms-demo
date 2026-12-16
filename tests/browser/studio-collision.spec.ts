import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'

const config = parseStudio({
  title: '编辑部', subtitle: '提及观察与营销日历', entity: '品牌', focus: '按记录日期核对回答',
  topics: ['春日书单'], channels: ['周刊'], formats: [
    {id:'article', label:'文章', hint:'整理材料', instruction:'写文章'},
    {id:'script', label:'脚本', hint:'准备对白', instruction:'写脚本'},
  ], ai: false, calendar: true, insights: true, accent: '#153b55',
})
async function setup(page:Page, duplicate:boolean) {
  const moduleURL = new URL('../../bridge/studio/compile.ts',import.meta.url)
  const { compileStudio }:{compileStudio(c:StudioConfig):SourceFiles} = await import(moduleURL.href)
  const files = compileStudio(config)
  const sandbox = await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
  const seed = {
    active:'a', brands:[{id:'a', name:'南岸'},{id:duplicate?'a':'b', name:'北岸'}],
    signals:['a','b'].map(brandId=>({
      id:'same', brandId, question:'问题'+brandId, source:'明灯', date:'2026-01-04', mentioned:true,
    })), tasks:[],
    docs:[{id:'article', brandId:'a', title:'旧稿', text:'正文', brief:'', format:'article', status:'approved', updated:1}],
    extra:'保留旧工作区字段',
  }
  const errors:string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {if (message.type() === 'error') errors.push(message.text())})
  if (page.viewportSize()!.width <= 400) await page.setViewportSize({width:320,height:740})
  await page.route('**/*', route => route.abort())
  await page.emulateMedia({colorScheme:'dark'})
  await page.goto('data:text/html,<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body></body>')
  await page.context().setOffline(true)
  await page.evaluate(({files,sandbox,seed}) => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts','allow-forms')
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
    const {port1, port2} = new MessageChannel()
    port1.onmessage = ({data}) => {
      if (data.type === 'save') Reflect.set(window,'journal',data.values.editorialWorkspace1)
      if (['content-request','storage-full','runtime-error'].includes(data.type)) console.error(data.type)
    }
    frame.onload = () => frame.contentWindow!.postMessage({
      type:'mount', files, values:{editorialWorkspace1:seed}, contentAI:false, contentGrant:false,
    },'*',[port2])
    frame.srcdoc = sandbox
    document.body.append(frame)
  },{files,sandbox,seed})
  const app = page.frameLocator('iframe')
  const click = (name:string) => app.getByRole('button',{name,exact:true}).click()
  const saved = () => page.evaluate(() => Reflect.get(window,'journal'))
  return {app,click,saved,seed,errors,picker:app.locator('#studio-context')}
}

test('旧档案标识重复时阻止读取和写入，切换页面仍显示原因', async ({page}) => {
  const {app,click,saved,errors,picker} = await setup(page,true)
  const main = app.locator('#st-main')
  await expect(main).toContainText('品牌档案标识重复，已停止写入')
  await expect(picker).toBeDisabled()
  await expect(app.locator('#studio')).not.toContainText(/南岸|北岸|旧稿|问题a/)
  await app.locator('nav [data-page="brands"]').click()
  await expect(main.locator('input,textarea,button')).toHaveCount(0)
  await click('提及观察')
  await expect(main).toContainText('标识重复')
  await expect(main).not.toContainText('问题a')
  expect(await app.locator('html').evaluate(n=>n.scrollWidth <= n.clientWidth)).toBe(true)
  expect(await saved()).toBeUndefined()
  expect(errors).toEqual([])
})

test('不同品牌同源观察可共用局部标识，切换后只显示所属记录', async ({page}) => {
  const {app,click,saved,seed,errors,picker} = await setup(page,false)
  const main = app.locator('#st-main')
  await click('提及观察')
  await expect(main).toContainText('问题a')
  await expect(main).not.toContainText('问题b')
  await picker.selectOption('b')
  await click('提及观察')
  await expect(main).toContainText('问题b')
  await expect(main).not.toContainText('问题a')
  await expect.poll(saved).toEqual({...seed,active:'b',topics:[]})
  expect(errors).toEqual([])
})
