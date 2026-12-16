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
const observations = [
  signal('p1', '2025-12-22', true), signal('p2', '2025-12-23', false),
  signal('p3', '2025-12-24', false), signal('p4', '2025-12-28', false),
  signal('c1', '2025-12-29', true), signal('c2', '2025-12-30', true),
  signal('c3', '2026-01-02', true), signal('c4', '2026-01-04', false),
  {...signal('old', '2025-12-21', false, '周报'), question:'明灯的回答准确吗？'},
  {...signal('c4', '2026-01-04', true, '另一来源', 'b'), question:'另一个品牌的问题'},
]
const plan = (id:string, date:string, status='planned', brandId='a') => ({
  id, brandId, status, title:'排期 ' + id, docId:'article', at:date + 'T09:00',
  text:'旧稿 ' + id, channel:'周刊', updated:1,
})

async function setup(page:Page, signals=observations, tasks:ReturnType<typeof plan>[] = []) {
  const moduleURL = new URL('../../bridge/studio/compile.ts',import.meta.url)
  const { compileStudio }:{compileStudio(c:StudioConfig):SourceFiles} = await import(moduleURL.href)
  const files = compileStudio(config)
  const sandbox = await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
  const seed = {
    active:'a', brands:[{id:'a', name:'南岸'},{id:'b', name:'北岸'}], signals, tasks,
    docs:[{id:'article', brandId:'a', title:'旧稿', text:'正文', brief:'', format:'article', status:'approved', updated:1}],
    extra:'保留旧工作区字段',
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
  const field = (name:string) => app.getByLabel(name,{exact:true})
  const week = (label:string) => app.getByRole('region',{name:label+'提及率'})
  const summary = app.getByRole('status',{name:'提及统计'})
  const saved = () => page.evaluate(() => Reflect.get(window,'journal'))
  const fit = async () => {
    const size = await app.locator('html').evaluate(n=>({width:n.clientWidth,content:n.scrollWidth}))
    expect(size.width).toBe(page.viewportSize()!.width)
    expect(size.content).toBeLessThanOrEqual(size.width)
    expect(errors).toEqual([])
  }
  await click('提及观察')
  return {app,click,field,week,summary,fit,saved}
}

test('本地自然周跨年，按品牌、来源及起止日期统计，样本不足与真实零值区分', async ({page}) => {
  const {app,click,field,week,summary,fit,saved} = await setup(page)
  const records = app.locator('.st-insights article')
  await expect(week('上周')).toContainText('2025-12-22 至 2025-12-28')
  await expect(week('本周')).toContainText('2025-12-29 至 2026-01-04')
  await expect(week('上周')).toContainText('25%')
  await expect(week('上周')).toContainText('1 / 4')
  await expect(week('本周')).toContainText('75%')
  await expect(week('本周')).toContainText('3 / 4')
  await expect(app.locator('.week-delta')).toContainText('+50 个百分点')
  await expect(field('来源筛选')).not.toContainText('另一来源')
  await field('按问题或回答来源检索').fill('明灯')
  await expect(records).toHaveCount(9)
  await field('来源筛选').selectOption('明灯')
  await expect(records).toHaveCount(8)
  await expect(summary).toContainText('4 / 8')
  await field('开始日期').fill('2025-12-28')
  await field('结束日期').fill('2025-12-29')
  await expect(records).toHaveCount(2)
  await expect(week('上周')).toContainText('0%')
  await expect(week('上周')).toContainText('0 / 1')
  await expect(app.locator('.week-delta')).toContainText('+100 个百分点')
  await field('开始日期').fill('2025-12-29')
  await expect(week('上周')).toContainText('样本不足')
  await expect(week('上周')).not.toContainText('0%')
  await expect(app.locator('.week-delta')).not.toContainText('个百分点')
  await expect(records).toHaveCount(1)
  await field('开始日期').fill('2026-01-01')
  await expect(app.getByRole('alert')).toContainText('开始日期不能晚于结束日期')
  await expect(records).toHaveCount(0)
  await expect(summary).not.toContainText('%')
  await click('清除筛选')
  await expect(app.locator('.week-delta')).toContainText('+50 个百分点')
  expect(await saved()).toBeUndefined()
  await fit()
  await field('当前品牌').selectOption('b')
  await click('提及观察')
  await expect(records).toHaveCount(1)
  await expect(records).toContainText('另一个品牌的问题')
  await expect(week('本周')).toContainText('1 / 1')
  await expect(field('来源筛选')).not.toContainText('明灯')
  await fit()
})

test('百分点用原始分数计算，筛选保留手填内容和旧字段，保存及删除同步更新', async ({page}) => {
  const signals = [
    signal('p1','2025-12-22',true), signal('p2','2025-12-23',true), signal('p3','2025-12-24',false),
    signal('c1','2025-12-29',true), signal('c2','2025-12-31',false), signal('c3','2026-01-01',false),
    signal('c1','2026-01-04',true,'异地','b'),
  ]
  const {app,click,field,summary,fit,saved} = await setup(page,signals)
  await expect(app.locator('.week-delta')).toContainText('-33.33 个百分点')
  await app.getByLabel('用户问题').fill('哪些书适合新年？')
  await app.getByRole('textbox',{name:/^回答来源/}).fill('明灯')
  await app.getByLabel('是否提及').selectOption('yes')
  await field('来源筛选').selectOption('明灯')
  await field('开始日期').fill('2025-12-22')
  await expect(app.getByLabel('用户问题')).toHaveValue('哪些书适合新年？')
  await click('保存记录')
  await expect(app.locator('.week-delta')).toContainText('-16.67 个百分点')
  await expect(field('开始日期')).toHaveValue('2025-12-22')
  await expect(field('来源筛选')).toHaveValue('明灯')
  await expect.poll(saved).toMatchObject({extra:'保留旧工作区字段',signals:[
    {brandId:'a',date:'2026-01-04',source:'明灯',mentioned:true},...signals,
  ]})
  const card = app.locator('article').filter({hasText:'问题 c1'})
  await card.getByRole('button',{name:'删除记录'}).click()
  await click('确定')
  await expect(app.locator('.week-delta')).toContainText('-33.33 个百分点')
  await expect.poll(saved).toMatchObject({signals:[
    {brandId:'a'},...signals.filter(r=>r.id!=='c1' || r.brandId!=='a'),
  ]})
  await fit()
})

test('周一零点本地换周，已有草稿保留，前一周缺少回答时不虚报变化', async ({page}) => {
  const {app,field,week,summary,fit} = await setup(page,[])
  await expect(week('上周')).toContainText('样本不足')
  await expect(week('本周')).toContainText('样本不足')
  await expect(summary).not.toContainText('%')
  await app.getByLabel('用户问题').fill('跨周未保存')
  await page.clock.fastForward(16000)
  await expect(week('本周')).toContainText('2026-01-05 至 2026-01-11')
  await expect(field('记录日期')).toHaveValue('2026-01-04')
  await expect(field('记录日期')).toHaveAttribute('max','2026-01-05')
  await expect(app.getByLabel('用户问题')).toHaveValue('跨周未保存')
  await fit()
})

test('本周日历只列周一至周日排期，跨月可定位、完成、改期，保留其他品牌同名任务', async ({page}) => {
  const tasks = [
    plan('旧周','2025-12-28'),plan('周一','2025-12-29'),plan('完成','2025-12-30','done'),
    plan('周日','2026-01-04'),plan('下周','2026-01-05'),plan('周一','2025-12-29','planned','b'),
  ]
  const {app,click,field,fit,saved} = await setup(page,[],tasks)
  await click('营销日历')
  const main = app.locator('.st-calendar')
  await expect(main).toContainText('全部待办 · 4')
  await click('本周')
  await expect(main).toContainText('2025-12-29 至 2026-01-04')
  await expect(main).toContainText('本周待办 · 2')
  await expect(main).toContainText('本周执行记录 · 1')
  await expect(main).not.toContainText('排期 旧周')
  await expect(main).not.toContainText('排期 下周')
  const days = main.locator('.days button')
  await expect(days).toHaveCount(7)
  await expect(days.first()).toHaveAccessibleName('2025-12-29，共1项，待办1项')
  await expect(days.last()).toHaveAccessibleName('2026-01-04，共1项，待办1项')
  await days.first().click()
  await expect(main.locator('article')).toContainText('排期 周一')
  await click('标记完成')
  await expect(main).toContainText('本周执行记录 · 2')
  await expect(main).toContainText('本周待办 · 1')
  await fit()
  await main.locator('article').getByRole('button',{name:'改期'}).click()
  await field('计划时间').fill('2026-01-05T09:30')
  await click('保存调整')
  await expect(main.locator('article.highlighted')).toContainText('排期 周一')
  await expect(app.locator('#st-status')).toContainText('本周之外')
  await expect.poll(saved).toMatchObject({tasks:tasks.map((t,i) => i === 1
    ? {...t,status:'done',at:'2026-01-05T09:30',updated:expect.any(Number)} : t)})
  await click('本周')
  await expect(main).not.toContainText('排期 周一')
  await click('月视图')
  await expect(main).toContainText('全部待办 · 3')
  await click('本周')
  await page.clock.fastForward(16000)
  await expect(main).toContainText('2026-01-05 至 2026-01-11')
  await expect(main).toContainText('排期 下周')
  await expect(main).not.toContainText('排期 周日')
  await fit()
})

test('周日开始填写排期，周一保留输入并按保存时的自然周定位', async ({page}) => {
  const {app,click,field,fit} = await setup(page,[])
  await click('营销日历')
  await click('本周')
  await click('新建排期')
  await field('发布渠道').fill('手写渠道')
  await page.clock.fastForward(16000)
  await expect(field('发布渠道')).toHaveValue('手写渠道')
  await field('计划时间').fill('2026-01-05T11:00')
  await click('保存排期')
  await expect(app.locator('.st-calendar')).toContainText('2026-01-05 至 2026-01-11')
  await expect(app.locator('#st-status')).not.toContainText('本周之外')
  await expect(app.locator('article.highlighted')).toContainText('手写渠道')
  await fit()
})
