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
const plan = (id:string, date:string, status='planned') => ({
  id, brandId:'a', status, title:'排期 ' + id, docId:'article', at:date + 'T09:00',
  text:'旧稿 ' + id, channel:'周刊', updated:1,
})

for (const narrow of [false, true]) {
  test('日历定位与切页 · ' + (narrow ? '320px' : '默认宽度'), async ({page}) => {
    if (narrow) await page.setViewportSize({width:320,height:568})
    const tasks = [
      ...Array.from({length:6}, (_,i) => plan(String(i),'2026-01-02')),
      plan('历史','2026-02-01','done'),
    ]
    const moduleURL = new URL('../../bridge/studio/compile.ts',import.meta.url)
    const { compileStudio }:{compileStudio(c:StudioConfig):SourceFiles} = await import(moduleURL.href)
    const files = compileStudio(config)
    const sandbox = await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
    const seed = {
      active:'a', brands:[{id:'a', name:'南岸'}], signals:[], tasks,
      docs:[{id:'article', brandId:'a', title:'旧稿', text:'正文', brief:'', format:'article', status:'approved', updated:1}],
    }
    const errors:string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {if (message.type() === 'error') errors.push(message.text())})
    await page.route('**/*', route => route.abort())
    await page.clock.setFixedTime(new Date('2026-01-04T12:00:00+08:00'))
    await page.goto('data:text/html,<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body></body>')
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
    const main = app.locator('.st-calendar')
    const day = (date:string) => main.getByRole('button',{name:new RegExp('^'+date+'，')})
    const heading = (name:string) => main.getByRole('heading',{name,exact:true})
    const card = main.locator('article.highlighted')
    // Synthetic inspection in an inactive frame must leave the host in control.
    await app.locator('[data-page="calendar"]').dispatchEvent('click')
    await day('2026-01-02').dispatchEvent('click')
    await expect(day('2026-01-02')).toHaveAttribute('aria-pressed','true')
    expect(await main.evaluate(()=>[document.hasFocus(), scrollY])).toEqual([false, 0])
    await app.locator('[data-page="library"]').dispatchEvent('click')
    await click('营销日历')
    await expect(day('2026-01-04')).toHaveAttribute('aria-pressed','true')
    expect(await main.evaluate(()=>scrollY)).toBe(0)
    await day('2026-01-02').click()
    await expect(heading('2026-01-02')).toBeInViewport({ratio:1})
    await expect(heading('2026-01-02')).toBeFocused()
    await expect(heading('排期 0')).toBeInViewport()
    await click('2026-01-02 09:00 · 周刊 · 排期 5')
    await expect(card).toBeFocused()
    await expect(card.getByRole('heading',{name:'排期 5'})).toBeInViewport()
    await click('查看记录 · 2026-02-01 09:00 · 周刊 · 排期 历史')
    await expect(card).toBeFocused()
    await expect(card.getByRole('heading',{name:'排期 历史'})).toBeInViewport()
    await click('上个月')
    await day('2026-01-03').press('Enter')
    await expect(heading('2026-01-03')).toBeFocused()
    await expect(main.getByText('当天没有安排。')).toBeInViewport()
    await click('本周')
    await day('2025-12-31').click()
    await expect(heading('2025-12-31')).toBeInViewport()
    await day('2026-01-02').evaluate(node => {
      if (node instanceof HTMLButtonElement) node.click()
      document.querySelector<HTMLButtonElement>('[data-page="library"]')!.click()
    })
    await expect(app.locator('.st-library')).toBeVisible()
    expect(await app.locator('html').evaluate(()=>scrollY)).toBe(0)
    expect(errors).toEqual([])
  })
}
