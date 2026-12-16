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
const signal = (id:string, date:string, mentioned:boolean, source='明灯', brandId='a') =>
  ({ id, date, mentioned, source, brandId, question:'问题 ' + id, note:'引文 ' + id })
test('本地复盘随筛选更新，可手动全选并保留表单', async ({page}) => {
  const signals = [
    signal('a1','2025-12-28',false),
    {...signal('a2','2025-12-29',true),note:''},
    signal('a3','2025-12-30',true,'周报'),
    signal('b1','2025-12-30',true,'其他来源','b'),
  ]
  const moduleURL = new URL('../../bridge/studio/compile.ts',import.meta.url)
  const { compileStudio }:{compileStudio(c:StudioConfig):SourceFiles} = await import(moduleURL.href)
  const files = compileStudio(config)
  const sandbox = await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
  const seed = {
    active:'a', brands:[{id:'a', name:'南岸'},{id:'b', name:'北岸'}], signals,
    docs:[], tasks:[],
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
  const field = (name:string) => app.getByLabel(name,{exact:true})
  const fit = async () => {
    const size = await app.locator('html').evaluate(n=>({width:n.clientWidth,content:n.scrollWidth}))
    expect(size.width).toBe(page.viewportSize()!.width)
    expect(size.content).toBeLessThanOrEqual(size.width)
    expect(errors).toEqual([])
  }
  await click('提及观察')
  const toggle = app.getByText('本地复盘摘要',{exact:true})
  const output = field('提及复盘摘要')
  await expect(output).toBeHidden()
  const draft = app.locator('.st-insights form textarea').first()
  await draft.fill('待补充')
  await toggle.click()
  await expect(output).toHaveJSProperty('readOnly',true)
  const initial = await output.inputValue()
  expect(initial).toContain('南岸')
  expect(initial).toContain('提及 / 回答总数：2 / 3（66.67%）')
  expect(initial).toContain('来源「周报」：1 / 1')
  expect(initial).toContain('2 条有引用备注')
  expect(initial).not.toMatch(/其他来源|问题 a|引文 a/)
  await click('全选摘要')
  expect(await output.evaluate((n:HTMLTextAreaElement) => n.value.slice(n.selectionStart,n.selectionEnd))).toBe(initial)
  await fit()
  await field('来源筛选').selectOption('明灯')
  await expect(output).toHaveValue(/本周较上周 \+100 个百分点/)
  await expect(output).not.toHaveValue(/周报/)
  await field('开始日期').fill('2025-12-29')
  await expect(output).toHaveValue(/上周 2025-12-22 至 2025-12-28 · 0 \/ 0（样本不足）/)
  await expect(output).toHaveValue(/本周较上周 样本不足/)
  await field('结束日期').fill('2025-12-28')
  await expect(output).toBeHidden()
  await expect(output).toHaveValue('')
  await click('清除筛选')
  await expect(output).toHaveValue(initial)
  await field('按问题或回答来源检索').fill('无匹配')
  await expect(output).toHaveValue(/提及 \/ 回答总数：0 \/ 0（样本不足）/)
  await expect(output).not.toHaveValue(/NaN|Infinity|明灯|周报/)
  await fit()
  await toggle.click()
  await expect(output).toBeHidden()
  await expect(draft).toHaveValue('待补充')
})
