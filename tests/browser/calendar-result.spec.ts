import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'

const config = parseStudio({
  title:'春汛手记', subtitle:'稿件与执行记录', entity:'品牌', focus:'记录项目进度',
  topics:['春汛'], channels:['周刊','视频号'], formats:[
    {id:'article',label:'文章',hint:'手稿',instruction:'整理手稿'},
    {id:'script',label:'脚本',hint:'分镜',instruction:'编排分镜'},
  ], ai:false, calendar:true, insights:false, accent:'#275958',
})
const script = '镜头一：水鸟飞过。\n镜头二：小船靠岸。'
const task = {id:'same',docId:'work',title:'春日',at:'2024-05-02T09:00',channel:'周刊',status:'planned',updated:1}
const seed = {
  brands:[{id:'a',name:'南岸'},{id:'b',name:'北岸'}],active:'a',signals:[],extra:'保留工作区字段',
  docs:[{id:'work',brandId:'a',title:'春日',text:script,format:'script',status:'approved',updated:1}],
  tasks:[
    {...task,brandId:'a',text:'旧版纯文本',extra:'保留任务字段'},
    {...task,brandId:'b',text:'另一品牌的快照'},
  ],
}
const link = '2024-05-02 09:00 · 周刊 · 春日'
const resultTime = '2024-05-02T09:15'

async function setup(page:Page, data:unknown=seed) {
  const url = new URL('../../bridge/studio/compile.ts',import.meta.url)
  const { compileStudio }:{compileStudio(config:StudioConfig):SourceFiles} = await import(url.href)
  const files = compileStudio(config)
  const sandbox = await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
  const errors:string[]=[]
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()) })
  await page.route('**/*', route => route.abort())
  if (page.viewportSize()!.width <= 400) await page.setViewportSize({width:320,height:740})
  await page.goto('data:text/html,<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body></body>')
  const app = page.frameLocator('iframe')
  const button = (name:string) => app.getByRole('button',{name,exact:true})
  const card = app.locator('article.highlighted')
  const action = (name:string) => card.getByRole('button',{name,exact:true}).click()
  const stored = () => page.evaluate(() => Reflect.get(window,'savedCalendar'))
  async function mount(snapshot:unknown) {
    await page.evaluate(({files,sandbox,snapshot})=>{
      const frame=document.createElement('iframe')
      frame.sandbox.add('allow-forms','allow-scripts')
      frame.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0'
      Reflect.set(window,'savedCalendar',snapshot)
      const {port1,port2}=new MessageChannel()
      port1.onmessage=({data})=>{
        if (!frame.isConnected) return
        if (data.type==='save') Reflect.set(window,'savedCalendar',data.values.editorialWorkspace1)
        if (['content-request','runtime-error'].includes(data.type)) console.error(data.type)
      }
      frame.onload=()=>frame.contentWindow!.postMessage({
        type:'mount',files,values:{editorialWorkspace1:snapshot},contentAI:false,contentGrant:false,
      },'*',[port2])
      frame.srcdoc=sandbox
      document.body.replaceChildren(frame)
    },{files,sandbox,snapshot})
    await app.locator('nav [data-page=calendar]').click()
  }
  const fits = async () => {
    await expect(app.locator('.st-calendar')).toBeVisible()
    const size=await app.locator('body').evaluate(() => ({width:innerWidth,content:document.documentElement.scrollWidth}))
    expect(size.width).toBe(page.viewportSize()!.width)
    expect(size.content).toBeLessThanOrEqual(size.width)
    expect(errors).toEqual([])
  }
  await mount(data)
  return {app,button,card,action,stored,mount,fits}
}

test('编辑执行结果，改期、重开和恢复待办仍保留原安排与品牌',async({page})=>{
  const {app,button,card,action,stored,mount,fits}=await setup(page)
  await button(link).click()
  await expect(card).toContainText('已逾期')
  await card.locator('summary').click()
  await expect(card.locator('.snapshot')).toHaveText('旧版纯文本')
  await expect(card.locator('.st-media')).toHaveCount(0)
  await action('记录结果')
  await app.getByLabel('实际执行时间').fill(resultTime)
  await app.getByLabel('执行结果',{exact:true}).fill('等待渠道审核')
  await fits()
  await button('保存结果').click()
  await expect(card).toContainText('等待渠道审核')
  await expect(button('标记完成')).toBeVisible()
  await action('编辑结果')
  await expect(app.getByLabel('实际执行时间')).toHaveValue(resultTime)
  await app.getByLabel('执行结果',{exact:true}).fill('已退回，补充署名后再提交。')
  await app.getByLabel('实际执行时间').fill('2024-05-02T09:30')
  await button('保存并标记完成').click()
  await expect(card).toContainText('标记完成时间')
  await expect(card).not.toContainText('已发布')
  await action('改期')
  await app.getByLabel('计划时间').fill('2024-06-12T08:45')
  await app.getByLabel('发布渠道').fill('视频号')
  await button('保存调整').click()
  await expect(card).toContainText('记录时的安排 · 2024-05-02 09:00 · 周刊')
  await expect(card).toContainText('执行结果 · 2024-05-02 09:30')
  await fits()
  const record='查看记录 · 2024-06-12 08:45 · 视频号 · 春日'
  await mount(await stored())
  await button(record).click()
  await expect(card).toContainText('已退回，补充署名后再提交。')
  await action('恢复待办')
  await expect(card).toContainText('已退回')
  await action('取消计划')
  await expect(app.getByRole('dialog')).toContainText('和执行结果')
  await button('取消').click()
  await expect.poll(stored).toMatchObject({extra:seed.extra,tasks:[
    {...seed.tasks[0],at:'2024-06-12T08:45',channel:'视频号',updated:expect.any(Number),
      execution:{at:'2024-05-02T09:30',planAt:task.at,channel:'周刊',text:'已退回，补充署名后再提交。'}},
    seed.tasks[1],
  ]})
  await app.getByLabel('当前品牌').selectOption('b')
  await app.locator('nav [data-page=calendar]').click()
  await button(link).click()
  await expect(app.locator('body')).not.toContainText('已退回')
  await expect(button(record)).toHaveCount(0)
  await action('标记完成')
  await expect(card).toContainText('未填写执行结果')
  await expect(card).toContainText('标记完成时间')
  await fits()
})

test('结果过长或时间无效时保留输入，离开须确认，可重试保存',async({page})=>{
  const prior={text:'上次反馈',at:resultTime,planAt:task.at,channel:task.channel,extra:'保留结果字段'}
  const {app,button,action,card,stored,fits}=await setup(page,{...seed,tasks:[{...seed.tasks[0],execution:prior}]})
  await button(link).click()
  await action('编辑结果')
  const field=app.getByLabel('执行结果',{exact:true})
  const time=app.getByLabel('实际执行时间')
  await field.fill('这次反馈')
  await time.fill('9998-01-01T09:00')
  await button('保存结果').click()
  await expect(app.locator('#st-status')).toContainText('不能晚于现在')
  await time.fill(resultTime)
  const oversized='甲'.repeat(35000)
  await field.fill(oversized)
  await button('保存并标记完成').click()
  await expect(app.locator('#st-status')).toContainText('存储空间不足')
  await expect(field).toHaveValue(oversized)
  expect((await stored()).tasks[0]).toMatchObject({execution:prior,status:'planned'})
  await field.fill('精简后的结果')
  await app.getByLabel('当前品牌').selectOption('b')
  await expect(app.getByRole('dialog')).toContainText('尚未保存')
  await button('取消').click()
  await expect(field).toHaveValue('精简后的结果')
  await expect(app.getByLabel('当前品牌')).toHaveValue('a')
  await button('保存结果').click()
  await expect(card).toContainText('精简后的结果')
  await action('编辑结果')
  await field.fill('准备放弃')
  await button('取消编辑').click()
  await expect(app.getByRole('dialog')).toContainText('尚未保存')
  await button('确定').click()
  await expect(card).toContainText('精简后的结果')
  await expect.poll(stored).toMatchObject({tasks:[{execution:{...prior,text:'精简后的结果'}}]})
  await fits()
})

test('按排期时的脚本预演，原稿变化不影响快照，折叠或离开时停止播放',async({page})=>{
  const {app,button,card,action,stored,mount,fits}=await setup(page,{...seed,tasks:[]})
  await button('新建排期').click()
  await app.getByLabel('计划时间').fill(task.at)
  await button('保存排期').click()
  await expect(card).toBeVisible()
  await expect.poll(stored).toMatchObject({tasks:[{
    brandId:'a',docId:'work',format:'script',title:'春日',text:script,channel:'周刊',at:task.at,
  }]})
  const current=await stored()
  await mount({...current,docs:[{...seed.docs[0],format:'article',text:'后来改成文章的内容'}]})
  await button(link).click()
  const summary=card.locator('summary')
  await expect(card.locator('.st-media')).toHaveCount(0)
  await summary.click()
  await expect(card.locator('.snapshot')).toHaveText(script)
  await expect(card.locator('.st-media')).toContainText('本地字幕预演')
  await expect(card.locator('.copy')).toContainText('水鸟飞过')
  await expect(card).not.toContainText('后来改成文章的内容')
  await button('下一镜').click()
  await expect(card.locator('.copy')).toContainText('小船靠岸')
  await fits()
  async function playing() {
    await button('播放').click()
    return button('暂停').elementHandle()
  }
  const collapsed=await playing()
  await summary.click()
  await expect(card.locator('.st-media')).toHaveCount(0)
  await expect.poll(()=>collapsed.evaluate(node=>node.textContent)).toBe('继续播放')
  await summary.click()
  const left=await playing()
  await action('记录结果')
  await expect.poll(()=>left.evaluate(node=>node.textContent)).toBe('继续播放')
  await app.locator('form summary').click()
  await app.getByLabel('定位分镜').press('ArrowRight')
  await button('取消编辑').click()
  await expect(app.getByRole('dialog')).toHaveCount(0)
  await expect(card).toBeVisible()
  await fits()
})
