import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'

const config = parseStudio({
  title:'日常编辑室', subtitle:'稿件与证据', entity:'品牌', focus:'策划书市活动',
  topics:['书市'], channels:['品牌官网','微信视频号'], formats:[
    {id:'article',label:'专栏',hint:'写一段',instruction:'整理手稿'},
    {id:'script',label:'脚本',hint:'镜头和口播',instruction:'设计分镜'},
  ], ai:true, calendar:true, insights:true, accent:'#164545',
})
const old = {id:'old',brandId:'a',status:'approved',title:'馆内书单',text:'已审定正文',
  brief:'创作需求：单独保留\n  目标渠道：引用中的其他平台\n目标渠道：馆内屏幕',
  updated:123,format:'article',extra:'保留旧字段'}
const signal = {id:'ref',brandId:'a',question:'书市几点开门？',note:'原文证据编号十七',
  source:'读者手记',date:'2025-05-04',mentioned:false}
const other = {...signal,brandId:'b',source:'另一品牌的证据'}
const base = {
  brands:[{id:'a',name:'书山'},{id:'b',name:'青水'}],active:'a',signals:[signal,other],
  docs:[old],tasks:[],topics:[],extra:'保留其他数据',
}

async function setup(page:Page,seed:unknown=base,insights=true) {
  const url=new URL('../../bridge/studio/compile.ts',import.meta.url)
  const {compileStudio}:{compileStudio(c:StudioConfig,topics:boolean):SourceFiles}=await import(url.href)
  const files=compileStudio({...config,insights},true)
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
        type:'mount',files,values:{editorialWorkspace1:db},contentAI:true,contentGrant:false,
      },'*',[port2])
      frame.srcdoc=sandbox
      document.body.replaceChildren(frame)
    },{files,sandbox,db})
    await expect(app.locator('#active-brand-name')).toBeVisible()
  }
  await mount(seed)
  const check = async () => {
    await expect(app.locator('main')).not.toContainText(other.source)
    expect(await app.locator('html').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true)
    expect(errors).toEqual([])
  }
  return {app,button,click,field,latest,mount,check}
}

test('从选题到审定，排期优先用稿件渠道，兼容旧要求并尊重排期的手工选择',async({page})=>{
  const unlabelled={...old,id:'other',title:'无指定渠道',brief:'创作需求：保留\n  目标渠道：引用内部文字'}
  const {app,click,field,latest,mount,check}=await setup(page,{...base,docs:[old,unlabelled]})
  await click('选题库')
  await click('新建选题')
  await field('用户问题').fill('书市开放时间')
  await field('参考事实与来源').fill('五月公告')
  await click('保存选题')
  await click('写专栏')
  await click('微信视频号')
  await field('正文').fill('上午十点开门')
  await click('审定入库')
  await expect.poll(latest).toMatchObject({docs:[{channel:'微信视频号',topicId:expect.any(String)},old,unlabelled]})
  await mount(await latest())
  await click('内容库')
  await app.locator('article').filter({hasText:'书市开放时间'}).getByText('查看详情与预览').click()
  await click('加入日历')
  const pick=app.getByRole('combobox',{name:'已审定稿件',exact:true})
  const channel=field('发布渠道')
  await expect(channel).toHaveValue('微信视频号')
  await pick.selectOption('old')
  await expect(channel).toHaveValue('馆内屏幕')
  await pick.selectOption('other')
  await expect(channel).toHaveValue('品牌官网')
  await channel.fill('手动安排')
  await pick.selectOption('old')
  await expect(channel).toHaveValue('手动安排')
  await click('微信视频号')
  await pick.selectOption('other')
  await expect(channel).toHaveValue('微信视频号')
  await click('保存排期')
  await expect(app.locator('article.highlighted')).toContainText('微信视频号')
  await app.locator('article.highlighted').getByRole('button',{name:'改期'}).click()
  await expect(channel).toHaveValue('微信视频号')
  await expect.poll(latest).toMatchObject({docs:[{channel:'微信视频号'},old,unlabelled],
    tasks:[{docId:'other',channel:'微信视频号',text:unlabelled.text}]})
  await check()
})

test('放弃新稿或改稿后不复活，明确派生时可恢复一次，未保存的目标渠道随副本传递',async({page})=>{
  const {app,click,field,latest,check}=await setup(page)
  const start=app.locator('header [data-page=compose]')
  const body=field('正文')
  await start.click()
  await field('稿件标题').fill('准备放弃')
  await body.fill('新稿未保存')
  await start.click()
  await click('取消')
  await expect(body).toHaveValue('新稿未保存')
  await start.click()
  await click('确定')
  await expect(body).toHaveValue('')
  await expect(field('稿件标题')).toHaveValue('')
  await click('内容库')
  await click('编辑')
  await expect(field('目标渠道')).toHaveValue('馆内屏幕')
  await body.fill('错误的改动')
  await click('内容库')
  await click('确定')
  await click('编辑')
  await expect(body).toHaveValue(old.text)
  await field('目标渠道').fill('馆外招牌')
  await body.fill('保留这段供派生')
  await click('脚本')
  await click('确定')
  await expect(field('目标渠道')).toHaveValue('馆外招牌')
  await expect(field('创作需求')).not.toHaveValue(/馆外招牌/)
  await click('审定入库')
  await expect.poll(latest).toMatchObject({docs:[{parentId:old.id,channel:'馆外招牌'},old]})
  await click('来源 · 专栏')
  await click('打开编辑')
  await expect(body).toHaveValue('保留这段供派生')
  await click('内容库')
  await click('确定')
  await app.locator('article').filter({hasText:old.text}).getByText('编辑',{exact:true}).click()
  await expect(body).toHaveValue(old.text)
  await expect(field('目标渠道')).toHaveValue('馆内屏幕')
  await check()
})

test('回答证据独立于创作需求，默认不发，重开双向回链，逐稿解除后才能删除',async({page})=>{
  const {app,button,click,field,latest,mount,check}=await setup(page)
  await click('提及观察')
  await click('带入创作')
  await expect(field('稿件标题')).toHaveValue(signal.question)
  await expect(field('创作需求')).toHaveValue('')
  await field('创作需求').fill('自主填写的要求')
  await field('正文').fill('上午十点')
  await app.getByText('参考回答 · 读者手记').click()
  await expect(app.locator('.st-compose details pre')).toContainText(signal.note)
  const original=field('待发送原文')
  await click('核对发送内容')
  await expect(original).toHaveText('')
  await field('本次生成引用原始回答').check()
  await click('刷新发送内容')
  await expect(original).toContainText(signal.note)
  await expect(original).not.toContainText('自主填写的要求')
  await expect(original).not.toContainText('上午十点')
  await check()
  await click('审定入库')
  await expect.poll(latest).toMatchObject({docs:[{signalId:signal.id,brief:'创作需求：自主填写的要求'},old]})
  await mount(await latest())
  await click('提及观察')
  await expect(button('删除记录')).toHaveCount(0)
  await click('查看稿件 · 专栏 · '+signal.question)
  await click('打开编辑')
  await expect(field('本次生成引用原始回答')).not.toBeChecked()
  await click('脚本')
  await click('核对发送内容')
  await expect(original).toHaveText('')
  await click('保存草稿')
  await click('查看原始记录')
  await expect(app.locator('.signal-focus')).toBeFocused()
  await expect(app.locator('.signal-focus')).toContainText('有 2 篇稿件引用')
  await click('查看稿件 · 脚本 · '+signal.question)
  await click('解除引用')
  await click('取消')
  await expect(button('查看原始记录')).toBeVisible()
  await click('解除引用')
  await click('确定')
  await click('提及观察')
  await expect(button('删除记录')).toHaveCount(0)
  await click('查看稿件 · 专栏 · '+signal.question)
  await click('解除引用')
  await click('确定')
  await click('提及观察')
  await click('删除记录')
  await click('确定')
  await expect.poll(latest).toMatchObject({signals:[other],extra:base.extra})
  const {docs}=await latest()
  expect(docs[0].signalId).toBeUndefined()
  expect(docs[1].signalId).toBeUndefined()
  expect(docs[1].text).toBe('上午十点')
  await check()
})

test('旧稿内嵌摘录不自动进入生成素材，缺失来源不得借用另一品牌的同名记录',async({page})=>{
  const legacy={...old,signalId:signal.id,brief:'创作需求：旧引用原文\n  第二行',text:'含引用的正文'}
  const {app,button,click,field,latest,check}=await setup(page,{...base,docs:[legacy],signals:[other]})
  await click('内容库')
  await click('查看详情与预览')
  await expect(app.locator('main')).toContainText('未找到当前品牌的原始回答')
  await expect(button('查看原始记录')).toHaveCount(0)
  await click('解除引用')
  await click('确定')
  await click('打开编辑')
  await expect(field('创作需求')).toHaveValue('旧引用原文\n第二行')
  await click('核对发送内容')
  await expect(field('待发送原文')).toHaveText('')
  await field('本次生成附带标题和要求').check()
  await click('刷新发送内容')
  await expect(field('待发送原文')).toContainText('旧引用原文')
  await expect(field('待发送原文')).not.toContainText(legacy.text)
  await expect.poll(latest).toMatchObject({signals:[other],docs:[{text:legacy.text,brief:legacy.brief,extra:old.extra}]})
  await check()
})
