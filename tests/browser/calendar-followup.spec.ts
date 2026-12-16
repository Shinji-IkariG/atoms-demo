import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'

const config = parseStudio({
  title: '编辑部', subtitle: '提及观察与营销日历', entity: '品牌', focus: '按记录日期核对回答',
  topics: ['春日书单'], channels: ['周刊'], formats: [
    {id:'article', label:'文章', hint:'整理材料', instruction:'写文章'},
    {id:'script', label:'脚本', hint:'准备对白', instruction:'写脚本'},
  ], ai: false, calendar: true, insights: false, accent: '#153b55',
})
const plan = (id:string, date:string, status='planned', brandId='a') => ({
  id, brandId, status, title:'排期 ' + id, docId:'article', at:date + 'T09:00',
  text:'旧稿 ' + id, channel:'周刊', updated:1,
})

test('本周按执行时间回看跨周结果，排期统计独立且隔离同 ID 品牌', async ({page}) => {
  await page.emulateMedia({colorScheme:'dark'})
  const result = (at:string) => ({at,planAt:'2025-12-25T10:00',channel:'日报',text:'已发布，等待反馈'})
  const tasks = [
    {...plan('提前','2026-01-03','done'),execution:result('2025-12-28T23:59')},
    {...plan('当周','2026-01-02','done'),execution:result('2025-12-29T00:00')},
    {...plan('延后','2025-12-28'),execution:result('2026-01-04T21:30')},
    {...plan('延后','2025-12-28','done','b'),title:'其他品牌',execution:result('2026-01-04T22:00')},
    plan('旧版','2025-12-30','done'),plan('未完成','2025-12-31'),
  ]
  const moduleURL = new URL('../../bridge/studio/compile.ts',import.meta.url)
  const { compileStudio }:{compileStudio(c:StudioConfig):SourceFiles} = await import(moduleURL.href)
  const files = compileStudio(config)
  const sandbox = await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
  const seed = {
    active:'a', brands:[{id:'a', name:'南岸'},{id:'b', name:'北岸'}], signals:[], tasks,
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
  const fit = async () => {
    const size = await app.locator('html').evaluate(n=>({width:n.clientWidth,content:n.scrollWidth}))
    expect(size.width).toBe(page.viewportSize()!.width)
    expect(size.content).toBeLessThanOrEqual(size.width)
    expect(errors).toEqual([])
  }
  await click('营销日历')
  await click('本周')
  const main = app.locator('.st-calendar')
  await expect(main).toContainText('按排期统计 · 共 4 项，待办 1 项，已完成 3 项')
  await expect(main).toContainText('本周执行记录 · 3')
  const links = main.getByRole('button',{name:/^查看记录/})
  await expect(links).toHaveText([/排期 延后$/, /排期 旧版$/, /排期 当周$/])
  await expect(main).not.toContainText('其他品牌')
  await fit()
  await links.first().click()
  const card = main.locator('article.highlighted')
  await expect(card).toBeFocused()
  await expect(card).toContainText('记录时的安排 · 2025-12-25 10:00 · 日报')
  await expect(card).toContainText('已发布，等待反馈')
  await card.locator('summary').click()
  await expect(card.locator('.snapshot')).toHaveText('旧稿 延后')
  await expect(main).toContainText('执行记录 · 4')
  await fit()
})
