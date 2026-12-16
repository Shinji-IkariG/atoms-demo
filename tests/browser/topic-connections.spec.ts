import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'

const config = parseStudio({
  title:'日常编辑室', subtitle:'稿件与证据', entity:'品牌', focus:'策划书市活动',
  topics:['书市'], channels:['品牌官网','微信视频号'], formats:[
    {id:'article',label:'专栏',hint:'写一段',instruction:'整理手稿'},
    {id:'script',label:'脚本',hint:'镜头和口播',instruction:'设计分镜'},
  ], ai:false, calendar:true, insights:true, accent:'#164545',
})
const foreign={id:'other',brandId:'b',topicId:'t',status:'draft',title:'其他品牌稿件',
  text:'正文',brief:'',updated:100,format:'script'}
const base={
  brands:[{id:'a',name:'书山'},{id:'b',name:'青水'}],active:'a',
  docs:[foreign],tasks:[],signals:[],topics:[
    {id:'t',brandId:'a',question:'开放时间',intent:'',answer:'',evidence:'',updated:100},
    {id:'u',brandId:'a',question:'场地安排',intent:'',answer:'',evidence:'',updated:101},
  ],
}
async function setup(page:Page,seed:unknown=base) {
  const url=new URL('../../bridge/studio/compile.ts',import.meta.url)
  const {compileStudio}:{compileStudio(c:StudioConfig,topics:boolean):SourceFiles}=await import(url.href)
  const files=compileStudio(config,true)
  const sandbox=await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/*',route=>route.abort())
  if (page.viewportSize()!.width < 500) await page.setViewportSize({width:320,height:680})
  await page.goto(`data:text/html,<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><body></body>`)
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
  await mount(seed)
  const check = async () => {
    await expect(app.locator('main')).not.toContainText(foreign.title)
    expect(await app.locator('html').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true)
    expect(errors).toEqual([])
  }
  return {app,button,click,field,latest,mount,check}
}

test('同题连续写两种稿件，回看、审核和重开时保持关联及统计',async({page})=>{
  const {app,click,field,latest,mount,check}=await setup(page)
  const topic=app.locator('article').filter({hasText:'开放时间'})
  const script=topic.locator('.topic-doc').filter({hasText:'脚本'})
  await click('选题库')
  await expect(topic).toContainText('已有 0 份稿件')
  await topic.getByText('写专栏').click()
  await field('正文').fill('专栏正文')
  await click('审定入库')
  await click('选题 · 开放时间')
  await click('写脚本')
  await expect(field('正文')).toHaveValue('')
  await field('正文').fill('脚本正文')
  expect((await latest()).docs).toHaveLength(2)
  await click('保存草稿')
  await click('选题 · 开放时间')
  await expect(topic).toContainText('已有 2 份稿件')
  await expect(script).toContainText('草稿')
  await expect(topic.locator('.topic-doc').filter({hasText:'专栏'})).toContainText('已审核')
  await check()
  await script.getByText('继续审核').click()
  await expect(field('正文')).toHaveValue('脚本正文')
  await click('审定入库')
  await expect.poll(latest).toMatchObject({docs:[
    {topicId:'t',format:'script',status:'approved'},
    {topicId:'t',format:'article',status:'approved'},foreign]})
  const saved=await latest()
  await mount(saved)
  await click('选题库')
  await expect(app.getByText('2 个选题 · 1 个已有稿件 · 共 2 份稿件')).toBeVisible()
  await app.getByRole('searchbox').fill('开放')
  await expect(app.getByText('1 个选题 · 1 个已有稿件 · 共 2 份稿件')).toBeVisible()
  await expect(script).toContainText('已审核')
  await check()
  await script.getByText('查看详情').click()
  await click('打开编辑')
  await expect(field('正文')).toHaveValue('脚本正文')
  expect(await latest()).toEqual(saved)
  await click('选题库')
  await topic.getByText('修改选题').click()
  await field('用户问题').fill('周末开放时间')
  await click('保存选题')
  await expect(topic.getByRole('heading',{name:'周末开放时间'})).toBeVisible()
  await expect(topic).toContainText('已有 2 份稿件')
  await expect.poll(latest).toMatchObject({docs:saved.docs,topics:[{question:'周末开放时间'},{}]})
  await check()
})
