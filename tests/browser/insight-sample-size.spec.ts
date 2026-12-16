import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'

const config = parseStudio({
  title: '编辑部', subtitle: '提及观察与营销日历', entity: '品牌', focus: '按记录日期核对回答',
  topics: ['春日书单'], channels: ['周刊'], formats: [
    {id:'article', label:'文章', hint:'整理材料', instruction:'写文章'},
    {id:'script', label:'脚本', hint:'准备对白', instruction:'写脚本'},
  ], ai: false, calendar: true, insights: true, accent: '#153b55',
})
test('手录周环比与两周样本同屏', async ({page}) => {
  const moduleURL = new URL('../../bridge/studio/compile.ts',import.meta.url)
  const { compileStudio }:{compileStudio(c:StudioConfig):SourceFiles} = await import(moduleURL.href)
  const files = compileStudio(config)
  const sandbox = await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
  const seed = {
    active:'a', brands:[{id:'a', name:'南岸'},{id:'b', name:'北岸'}], signals:[],
    docs:[], tasks:[],
  }
  const errors:string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {if (message.type() === 'error') errors.push(message.text())})
  if (page.viewportSize()!.width <= 400) await page.setViewportSize({width:320,height:640})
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
  const field = (name:string) => app.getByLabel(name,{exact:true})
  await click('提及观察')
  const comparison = app.locator('.week-comparison')
  const check = async (current:string, last:string, delta:string) => {
    await expect(comparison.locator('.week-delta')).toHaveText('本周较上周 ' + delta)
    await expect(comparison.locator('.week-samples span')).toHaveText(['本周 ' + current, '上周 ' + last])
    await expect(comparison).toContainText('手录提及率（提及数 / 回答总数）')
    await app.locator('html').evaluate(n => n.ownerDocument.defaultView!.scrollTo(0,0))
    await expect(comparison).toBeInViewport({ratio:1})
    expect(await app.locator('html').evaluate(n => n.scrollWidth <= n.clientWidth)).toBe(true)
    expect(errors).toEqual([])
  }
  await check('无样本','无样本','样本不足')
  const form = app.locator('.st-insights form')
  for (const [date,hits] of [['2025-12-28',1],['2026-01-04',3]] as const) {
    for (let i=0;i<4;i++) {
      await form.locator('textarea').first().fill('书单 ' + i)
      await form.locator('input[type=date]').fill(date)
      await form.locator('input:not([type=date])').fill(i<1 ? '甲' : '乙')
      await form.locator('select').selectOption(i<hits ? 'yes' : 'no')
      await click('保存记录')
    }
    if (hits===1) await check('无样本','1 / 4','样本不足')
  }
  await check('3 / 4','1 / 4','+50 个百分点')
  if (page.viewportSize()!.width===320) {
    await page.setViewportSize({width:390,height:844})
    await check('3 / 4','1 / 4','+50 个百分点')
  }
  await field('来源筛选').selectOption('乙')
  await check('2 / 3','0 / 3','+66.67 个百分点')
  await click('清除筛选')
  await check('3 / 4','1 / 4','+50 个百分点')
})
