import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'

const config = parseStudio({
  title:'日常编辑室', subtitle:'稿件与证据', entity:'品牌', focus:'策划书市活动',
  topics:['书市'], channels:['品牌官网','微信视频号'], formats:[
    {id:'article',label:'专栏',hint:'写一段',instruction:'整理手稿'},
    {id:'script',label:'脚本',hint:'镜头和口播',instruction:'设计分镜'},
  ], ai:false, calendar:true, insights:false, accent:'#164545',
})
async function setup(page:Page) {
  const url=new URL('../../bridge/studio/compile.ts',import.meta.url)
  const {compileStudio}:{compileStudio(c:StudioConfig,topics:boolean):SourceFiles}=await import(url.href)
  const files=compileStudio(config,true)
  const sandbox=await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/*',route=>route.abort())
  if (page.viewportSize()!.width < 500) await page.setViewportSize({width:320,height:680})
  await page.goto('data:text/html,<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body></body>')
  const app=page.frameLocator('iframe')
  const button=(name:string)=>app.getByRole('button',{name,exact:true})
  const click=(name:string)=>button(name).click()
  const field=(name:string)=>app.getByLabel(name,{exact:true})
  const latest=()=>page.evaluate(()=>Reflect.get(window,'latest'))
  async function mount(db:unknown) {
    await page.evaluate(({files,sandbox,db})=>{
      const frame=document.createElement('iframe')
      frame.sandbox.add('allow-forms','allow-scripts')
      frame.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0'
      Reflect.set(window,'latest',db)
      const {port1,port2}=new MessageChannel()
      port1.onmessage=({data})=>{
        if(!frame.isConnected)return
        if(data.type==='save')Reflect.set(window,'latest',data.values.editorialWorkspace1)
        if(['content-request','runtime-error','storage-full'].includes(data.type))console.error(data.type)
      }
      frame.onload=()=>frame.contentWindow!.postMessage({
        type:'mount',files,values:{editorialWorkspace1:db},contentAI:false,contentGrant:false,
      },'*',[port2])
      frame.srcdoc=sandbox
      document.body.replaceChildren(frame)
    },{files,sandbox,db})
    await expect(app.locator('#active-brand-name')).toBeVisible()
  }
  await mount({brands:[{id:'a',name:'山间书社'}],active:'a',docs:[],tasks:[],signals:[],topics:[]})
  const check = async () => {
    expect(await app.locator('html').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true)
    expect(errors).toEqual([])
  }
  return {app,button,click,field,latest,mount,check}
}

test('同一选题的两篇定稿同时排期，撤回原稿和跨月改期保留各自的执行状态', async ({page}) => {
  const {app,button,click,field,latest,mount,check}=await setup(page)
  const card=app.locator('article.highlighted')
  const action=(name:string)=>card.getByRole('button',{name,exact:true}).click()
  const at='2024-05-02T09:00'
  const moved='2024-06-03T11:00'
  const executed='2024-05-02T09:15'
  const feedback='现场已核对'
  await click('选题库')
  await click('新建选题')
  await field('用户问题').fill('书市如何入场？')
  await click('保存选题')
  async function schedule(title:string,text:string) {
    await click('写专栏')
    await field('稿件标题').fill(title)
    await field('正文').fill(text)
    await click('审定入库')
    await click('加入日历')
    await field('计划时间').fill(at)
    await field('发布渠道').fill('周刊')
    await click('保存排期')
    await expect(card).toContainText(title)
  }
  await schedule('入场须知','从南门入场')
  await click('选题库')
  await schedule('交通指南','乘车至南站')
  await click('2024-05-02 09:00 · 周刊 · 入场须知')
  await action('记录结果')
  await field('实际执行时间').fill(executed)
  await field('执行结果').fill(feedback)
  await click('保存并标记完成')
  await expect(card).toContainText('已完成')
  await expect.poll(latest).toMatchObject({tasks:[
    {status:'done',markedDoneAt:expect.any(Number),execution:{at:executed,text:feedback,planAt:at,channel:'周刊'}},
    {status:'planned'}
  ]})
  const {docs,tasks,topics}=await latest()
  expect(topics).toHaveLength(1)
  expect(docs).toMatchObject([
    {topicId:topics[0].id,id:tasks[1].docId,title:'交通指南'},
    {topicId:topics[0].id,id:tasks[0].docId,title:'入场须知'}
  ])
  expect(tasks[0].docId).not.toBe(tasks[1].docId)
  await check()

  await click('内容库')
  await app.locator('article').filter({hasText:'入场须知'}).getByText('编辑',{exact:true}).click()
  await field('稿件标题').fill('新版须知')
  await field('正文').fill('改从北门入场')
  await click('改存为草稿')
  await expect.poll(latest).toMatchObject({docs:expect.arrayContaining([
    expect.objectContaining({id:tasks[0].docId,status:'draft',text:'改从北门入场'})
  ]),tasks})
  await app.locator('nav [data-page=calendar]').click()
  await click('查看记录 · 2024-05-02 09:00 · 周刊 · 入场须知')
  await action('改期')
  await field('计划时间').fill(moved)
  await field('发布渠道').fill('月刊')
  await click('保存调整')
  const changed={...tasks[0],at:moved,channel:'月刊',updated:expect.any(Number)}
  await expect.poll(async () => (await latest()).tasks).toEqual([changed,tasks[1]])

  await mount(await latest())
  await app.locator('nav [data-page=calendar]').click()
  await expect(app.getByText('全部待办 · 1',{exact:true})).toBeVisible()
  await click('2024-05-02 09:00 · 周刊 · 交通指南')
  await expect(card).not.toContainText(feedback)
  await expect(button('标记完成')).toBeVisible()
  await click('查看记录 · 2024-06-03 11:00 · 月刊 · 入场须知')
  await card.locator('summary').click()
  await expect(card.locator('.snapshot')).toHaveText('从南门入场')
  await expect(card).toContainText('记录时的安排 · 2024-05-02 09:00 · 周刊')
  await expect(card).toContainText(feedback)
  await expect(card).toContainText('已完成')
  await check()
  await action('恢复待办')
  await expect(app.getByText('全部待办 · 2',{exact:true})).toBeVisible()
  await expect(card).toContainText(feedback)
  await expect.poll(async () => (await latest()).tasks).toEqual([{...changed,status:'planned'},tasks[1]])
  await check()
})
