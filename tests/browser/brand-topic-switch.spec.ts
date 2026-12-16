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
const brands = [{id:'a',name:'书山'},{id:'b',name:'青水'}]
const shared = brands.map(({id,name})=>({
  id:'shared',brandId:id,question:'活动地址',intent:'',answer:'',evidence:name+'地图',updated:100,
}))
const base = {brands,active:'a',docs:[],tasks:[],signals:[],topics:shared}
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
    expect(await app.locator('html').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true)
    expect(errors).toEqual([])
  }
  return {app,button,click,field,latest,mount,check}
}

test('同题跨品牌起草、删除同号选题并重开，来源、渠道与统计按品牌隔离',async({page})=>{
  const {app,click,field,latest,mount,check}=await setup(page)
  const question='开放时间'
  const card=(title:string)=>app.locator('article').filter({has:app.getByRole('heading',{name:title,exact:true})})
  const topic=card(question)
  const address=card('活动地址')
  const switchTo=async(name:string)=>{
    await app.locator('#studio-context').selectOption({label:name})
    await expect(app.locator('#active-brand-name')).toHaveText(name)
    await click('选题库')
  }
  const stats=async(count:number)=>{
    await expect(app.getByText(count+' 个选题 · 1 个已有稿件 · 共 1 份稿件')).toBeVisible()
    await expect(topic).toContainText('已有 1 份稿件')
    await expect(topic.getByText('移除选题')).toHaveCount(0)
    await check()
  }
  await click('选题库')
  for(const {name} of brands){
    if(name==='青水') await switchTo(name)
    await expect(topic).toHaveCount(0)
    await click('新建选题')
    await field('用户问题').fill(question)
    await field('参考事实与来源').fill(name+'初稿')
    await click('保存选题')
    await expect(topic).toBeVisible()
  }
  await expect.poll(async()=> (await latest()).topics).toMatchObject([
    {brandId:'b',question},{brandId:'a',question},...shared,
  ])
  const [b,a]=(await latest()).topics
  expect(a.id).not.toBe(b.id)
  const cases=[
    {...a,name:'书山',channel:'品牌官网',answer:'上午开放'},
    {...b,name:'青水',channel:'微信视频号',answer:'下午开放'},
  ]
  for(const {name,channel,answer,id,brandId} of cases){
    await switchTo(name)
    await topic.getByText('修改选题').click()
    await expect(field('参考事实与来源')).toHaveValue(name+'初稿')
    await field('参考事实与来源').fill(name+'公告')
    await app.getByLabel(/^核心回答/).fill(answer)
    await click('保存选题')
    await topic.getByText('写专栏').click()
    await expect(field('创作需求')).toHaveValue(question+'\n核心回答：'+answer+'\n可核对依据：'+name+'公告')
    await expect(field('目标渠道')).toHaveValue('')
    await click(channel)
    await field('正文').fill(name+answer)
    await click('保存草稿')
    await expect.poll(async()=> (await latest()).docs[0]).toMatchObject({
      brandId,topicId:id,channel,title:question,text:name+answer,status:'draft',
    })
    await click('选题库')
    await stats(2)
  }
  const before=await latest()
  await address.getByText('移除选题').click()
  await click('确定')
  await stats(1)
  await expect.poll(latest).toEqual({...before,topics:[before.topics[0],before.topics[1],shared[0]]})
  await mount(await latest())
  await expect(app.locator('#active-brand-name')).toHaveText('青水')
  await click('选题库')
  for(const {name,channel,answer} of [...cases].reverse()){
    if(name==='书山') {
      await switchTo(name)
      await address.getByText('参考依据').click()
      await expect(address).toContainText('书山地图')
      await stats(2)
    } else {
      await expect(address).toHaveCount(0)
      await stats(1)
    }
    await topic.getByText('参考依据').click()
    await expect(topic).toContainText(name+'公告')
    await topic.getByText('继续审核').click()
    await expect(field('目标渠道')).toHaveValue(channel)
    await expect(field('正文')).toHaveValue(name+answer)
    await expect(field('创作需求')).toHaveValue(question+'\n核心回答：'+answer+'\n可核对依据：'+name+'公告')
    await check()
  }
})
