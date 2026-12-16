import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'

const config = parseStudio({
  title:'日常编辑室', subtitle:'稿件与证据', entity:'品牌', focus:'策划书市活动',
  topics:['书市'], channels:['品牌官网','微信视频号'], formats:[
    {id:'article',label:'专栏',hint:'写一段',instruction:'整理手稿'},
    {id:'script',label:'脚本',hint:'镜头和口播',instruction:'设计分镜'},
  ], ai:true, calendar:true, insights:true, accent:'#164545',
})
test('同题不同来源，未提及记录生成草稿后仍可核对要求和来源', async ({page}) => {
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
        if(data.type==='content-request'){
          Reflect.get(window,'requests').push([data.instruction,data.input])
          port1.postMessage({type:'content-result',token:data.token,text:'周末阅读指南'})
        }
        if(data.type==='save')Reflect.set(window,'latest',data.values.editorialWorkspace1)
        if(['runtime-error','storage-full'].includes(data.type))console.error(data.type)
      }
      frame.onload=()=>frame.contentWindow!.postMessage({
        type:'mount',files,values:{editorialWorkspace1:db},contentAI:true,contentGrant:true,
      },'*',[port2])
      frame.srcdoc=sandbox
      document.body.replaceChildren(frame)
    },{files,sandbox,db})
    await expect(app.locator('#active-brand-name')).toBeVisible()
  }
  await page.evaluate(() => Reflect.set(window,'requests',[]))
  const requests = () => page.evaluate(() => Reflect.get(window,'requests'))
  await mount({active:'a',brands:[{id:'a',name:'书山',facts:'馆藏三千册'}],signals:[],docs:[],tasks:[]})
  await click('提及观察')
  const question = '周末去哪里读书？'
  const note = '只推荐了市图书馆'
  for (const [source,mentioned,answer] of [['青灯','no',note],['白帆','yes','推荐书山']] as const) {
    await app.getByLabel(/^用户问题/).fill(question)
    await app.getByLabel(/^回答来源/).fill(source)
    await field('记录日期').fill('2025-05-04')
    await app.getByLabel(/^是否提及/).selectOption(mentioned)
    await app.getByLabel(/^引用备注/).fill(answer)
    await click('保存记录')
  }
  const missing = app.getByRole('article').filter({hasText:'青灯'})
  await expect(missing).toContainText('未提及')
  await missing.getByText('带入创作').click()
  await expect(field('稿件标题')).toHaveValue(question)
  const title = '周末自习去处'
  const need = '列出开放时间\n目标渠道：保留为引文'
  await field('稿件标题').fill(title)
  await field('创作需求').fill('介绍藏书')
  await field('正文').fill('仅供本地校对')
  await field('本次生成引用原始回答').check()
  await field('本次生成附带标题和要求').check()
  await click('核对发送内容')
  const preview = field('待发送原文')
  await expect(preview).toContainText(note)
  await field('创作需求').fill(need)
  await field('本次生成引用原始回答').uncheck()
  await click('申请生成候选稿')
  await expect(app.getByText(/本次未发送/)).toBeVisible()
  expect(await requests()).toEqual([])
  const input = '内容形式：专栏\n\n标题：'+title+'\n\n创作需求：列出开放时间\n  目标渠道：保留为引文'
  expect(await preview.textContent()).toBe(input)
  await click('申请生成候选稿')
  await click('采纳并替换正文')
  await click('确定')
  expect(await requests()).toEqual([['整理手稿',input]])
  await click('保存草稿')
  await expect.poll(latest).toMatchObject({docs:[{title,text:'周末阅读指南'}]})
  await mount(await latest())
  await click('提及观察')
  await app.getByText('本地复盘摘要',{exact:true}).click()
  const summary = field('提及复盘摘要')
  await expect(summary).toHaveValue(/来源「青灯」：0 \/ 1/)
  await expect(summary).toHaveValue(/来源「白帆」：1 \/ 1/)
  await field('来源筛选').selectOption('青灯')
  await expect(summary).not.toHaveValue(/白帆/)
  await missing.getByText('查看稿件 · 专栏 · '+title).click()
  await click('打开编辑')
  const materials = app.getByRole('group',{name:'生成素材'})
  await expect(materials.getByRole('checkbox')).toHaveCount(4)
  await expect(materials.getByRole('checkbox',{checked:true})).toHaveCount(0)
  await expect(field('创作需求')).toHaveValue(need)
  await expect(field('正文')).toHaveValue('周末阅读指南')
  await app.getByText('参考回答 · 青灯').click()
  await expect(app.locator('details pre').filter({hasText:note})).toContainText(question)
  await click('核对发送内容')
  await expect(preview).toHaveText('')
  await expect(button('申请生成候选稿')).toBeDisabled()
  expect(await app.locator('html').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true)
  expect(errors).toEqual([])
})
