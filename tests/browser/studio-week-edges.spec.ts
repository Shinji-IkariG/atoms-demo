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
async function setup(page:Page) {
  const moduleURL = new URL('../../bridge/studio/compile.ts',import.meta.url)
  const { compileStudio }:{compileStudio(c:StudioConfig):SourceFiles} = await import(moduleURL.href)
  const files = compileStudio(config)
  const sandbox = await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
  const seed = {
    active:'a', brands:[{id:'a', name:'南岸'}, {id:'b', name:'北岸'}],
    docs:[], tasks:[],
    signals:[
      ['2023-12-24','甲',true,'a'],
      ['2023-12-25','甲',false,'a'],
      ['2023-12-31','甲',true,'a'],
      ['2023-12-31','乙',true,'a'],
      ['2023-12-31','甲',false,'b'],
    ].map(([date,source,mentioned,brandId], i) => ({date,source,mentioned,brandId,id:String(i),question:'书单'})),
  }
  const errors:string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {if (message.type() === 'error') errors.push(message.text())})
  if (page.viewportSize()!.width <= 400) await page.setViewportSize({width:320,height:740})
  await page.route('**/*', route => route.abort())
  await page.emulateMedia({colorScheme:'dark'})
  await page.goto('data:text/html,<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body></body>')
  await page.context().setOffline(true)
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
  await app.getByRole('button',{name:'提及观察'}).click()
  return {app,errors}
}

for (const [timezoneId, offset] of [['Asia/Shanghai','+08:00'], ['America/Los_Angeles','-08:00']] as const) {
  test.describe(timezoneId, () => {
    test.use({timezoneId})
    test('跨年午夜换周后逐条统计回答，复盘摘要与筛选同步', async ({page}) => {
      await page.clock.install({time:new Date('2023-12-31T23:58:00'+offset)})
      await page.clock.pauseAt(new Date('2023-12-31T23:59:55'+offset))
      const {app,errors} = await setup(page)
      const summary = app.getByLabel('提及复盘摘要')
      const empty = '0 / 0（样本不足）'
      const old = '2023-12-18 至 2023-12-24'
      const december = '2023-12-25 至 2023-12-31'
      const january = '2024-01-01 至 2024-01-07'
      async function check(last:string, current:string, delta:string, sunday=false) {
        const lines = (await summary.inputValue()).split('\n')
        for (const [label,range,rate] of [
          ['上周', sunday ? old : december, last],
          ['本周', sunday ? december : january, current],
        ] as const) {
          const card = app.getByRole('region',{name:label+'提及率'})
          await expect(card).toContainText(range)
          await expect(card.locator('.stat')).toHaveText(rate.slice(rate.indexOf('（')+1,-1))
          if (rate !== empty) await expect(card).toContainText(rate.slice(0,rate.indexOf('（')))
          expect(lines).toContain(label+' '+range+' · '+rate)
        }
        await expect(app.locator('.week-delta')).toHaveText('本周较上周 '+delta)
        expect(lines).toContain('本周较上周 '+delta)
      }
      await app.getByText('本地复盘摘要').click()
      await check('1 / 1（100%）','2 / 3（66.67%）','-33.33 个百分点',true)
      await page.clock.fastForward(20000)
      await expect(app.getByLabel('记录日期')).toHaveValue('2024-01-01')
      await check('2 / 3（66.67%）',empty,'样本不足')
      const form = app.locator('form')
      for (const mentioned of ['yes','no']) {
        await form.getByLabel('用户问题').fill('书单')
        await form.getByLabel('回答来源').fill('甲')
        await form.getByLabel('是否提及').selectOption(mentioned)
        await form.getByText('保存记录').click()
      }
      await check('2 / 3（66.67%）','1 / 2（50%）','-16.67 个百分点')
      async function filter() {
        await app.getByLabel('来源筛选').selectOption('甲')
        await app.getByLabel('开始日期').fill('2023-12-31')
        await app.getByLabel('结束日期').fill('2024-01-01')
      }
      await filter()
      await check('1 / 1（100%）','1 / 2（50%）','-50 个百分点')
      await expect(summary).toHaveValue(/来源「甲」：2 \/ 3（66.67%）/)
      await app.getByLabel('来源筛选').selectOption('乙')
      await app.getByLabel('开始日期').fill('2024-01-01')
      await check(empty,empty,'样本不足')
      await expect(summary).toHaveValue(/当前无记录/)
      await app.locator('#studio-context').selectOption('b')
      await app.getByRole('button',{name:'提及观察'}).click()
      await filter()
      await check('0 / 1（0%）',empty,'样本不足')
      await expect(summary).toHaveValue(/^北岸/)
      expect(await app.locator('html').evaluate(n=>n.scrollWidth <= n.clientWidth)).toBe(true)
      expect(errors).toEqual([])
    })
  })
}
