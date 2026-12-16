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
const signal = (id:string, date:string, mentioned:boolean, source='明灯', brandId='a') =>
  ({ id, date, mentioned, source, brandId, question:'问题 ' + id, note:'引文 ' + id })
async function setup(page:Page, mode:'queue'|'review'|'gap') {
  const doc = {brandId:'a', brief:'', format:'article', status:'draft', updated:1}
  const docs = [
    {...doc,id:'approved',title:'已排期',status:'approved',text:'定稿',signalId:'linked'},
    {...doc,id:'foreign',title:'其他品牌',brandId:'b',text:'正文',signalId:'open'},
    ...mode === 'gap' ? [] : [
      {...doc,id:'empty',title:'提纲',text:' ',updated:2},
      {...doc,id:'review',title:'待核对',text:'正文'},
    ],
  ]
  const signals = [signal('open','2026-01-01',false),signal('linked','2026-01-02',false),
    signal('seen','2026-01-03',true),signal('other','2026-01-04',false,'其他','b')]
  const plan = {brandId:'a',status:'planned',docId:'approved',text:'定稿',channel:'周刊',updated:1}
  const tasks = [
    {...plan,id:'done',title:'已完成',status:'done',at:'2025-01-01T09:00'},
    {...plan,id:'other',title:'其他排期',brandId:'b',at:'2024-01-01T09:00'},
    ...mode === 'queue' ? [
      {...plan,id:'later',title:'下周发布',at:'2026-01-09T09:00'},
      {...plan,id:'late',title:'昨日发布',at:'2026-01-03T09:00'},
    ] : [],
  ]
  const moduleURL = new URL('../../bridge/studio/compile.ts',import.meta.url)
  const { compileStudio }:{compileStudio(c:StudioConfig):SourceFiles} = await import(moduleURL.href)
  const files = compileStudio(config)
  const sandbox = await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
  const seed = {
    active:'a', brands:[{id:'a', name:'南岸'},{id:'b', name:'北岸'}], signals, tasks,
    docs,
  }
  const errors:string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {if (message.type() === 'error') errors.push(message.text())})
  if (page.viewportSize()!.width <= 400) await page.setViewportSize({width:320,height:740})
  await page.route('**/*', route => route.abort())
  await page.clock.install({time:new Date('2026-01-04T23:58:00+08:00')})
  await page.goto('data:text/html,<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body></body>')
  await page.clock.pauseAt(new Date('2026-01-04T23:59:50+08:00'))
  await page.evaluate(({files,sandbox,seed}) => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts','allow-forms')
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
    const {port1, port2} = new MessageChannel()
    port1.onmessage = ({data}) => {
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
  const fit = async () => {
    const size = await app.locator('html').evaluate(n=>({width:n.clientWidth,content:n.scrollWidth}))
    expect(size.width).toBe(page.viewportSize()!.width)
    expect(size.content).toBeLessThanOrEqual(size.width)
    expect(errors).toEqual([])
  }
  const next = app.locator('.ov-next')
  await expect(next).toBeVisible()
  await expect(app.locator('.st-overview')).not.toContainText(/其他品牌|其他排期|已完成/)
  await fit()
  return {app,click,next,fit}
}

test('逾期优先，时间线与回答分别定位到对应记录',async ({page})=>{
  const {app,click,next,fit} = await setup(page,'queue')
  await expect(next).toContainText('已逾期')
  await click('查看安排')
  await expect(app.locator('.highlighted')).toContainText('昨日发布')
  await click('概览')
  await click('查看待办')
  await expect(app.locator('.highlighted')).toContainText('下周发布')
  await click('概览')
  await click('未提及且未关联稿件 · 1 条回答，查看最新')
  await expect(app.locator('.signal-focus')).toContainText('问题 open')
  await fit()
})

test('有正文的草稿优先于较新的空稿',async ({page})=>{
  const {app,click,next,fit} = await setup(page,'review')
  await expect(next).toContainText('待核对')
  await click('核对并审定')
  await expect(app.getByLabel('稿件标题')).toHaveValue('待核对')
  await fit()
})

test('稿件均已排期后查看未关联的回答',async ({page})=>{
  const {app,click,next,fit} = await setup(page,'gap')
  await expect(next).toContainText('问题 open')
  await click('查看回答')
  await expect(app.locator('.signal-focus')).toContainText('问题 open')
  await fit()
})
