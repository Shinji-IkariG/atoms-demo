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

test('编辑原稿后返回同日指定排期，保留快照并隔离品牌', async ({page}) => {
  const tasks = [
    plan('首项','2026-01-02'),
    plan('目标','2026-01-02'),
  ]
  const moduleURL = new URL('../../bridge/studio/compile.ts',import.meta.url)
  const { compileStudio }:{compileStudio(c:StudioConfig):SourceFiles} = await import(moduleURL.href)
  const files = compileStudio(config)
  const sandbox = await readFile(new URL('../../shared/sandbox.html',import.meta.url),'utf8')
  const seed = {
    active:'a', brands:[{id:'a', name:'南岸'},{id:'b',name:'北岸'}], signals:[], tasks,
    docs:[{id:'article', brandId:'a', title:'最新原稿', text:'正文', brief:'', format:'article', status:'approved', updated:1},
      {id:'foreign',brandId:'b',title:'北岸原稿',text:'北岸正文',brief:'',format:'article',status:'approved',updated:1}],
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
  const card = main.locator('article.highlighted')
  const body = app.getByPlaceholder('直接撰写或粘贴正文，预览会同步更新')
  const back = app.getByRole('button', {name:'返回日历'})
  const target = main.locator('article').filter({hasText:'排期 目标'})
  async function edit() {
    await target.getByText('查看原稿').click()
    await click('打开编辑')
  }
  async function checkReturn() {
    await expect(day('2026-01-02')).toHaveAttribute('aria-pressed','true')
    await expect(main.getByRole('button',{name:'本周',exact:true})).toHaveAttribute('aria-pressed','true')
    await expect(card).toBeFocused()
    await expect(card.getByRole('heading',{name:'排期 目标'})).toBeInViewport()
  }

  await click('营销日历')
  await click('本周')
  await day('2026-01-02').click()
  await edit()
  await body.fill('修订后的正文')
  await back.click()
  await expect(app.getByText(/有编辑尚未保存/)).toBeVisible()
  await click('取消')
  await expect(body).toHaveValue('修订后的正文')
  await click('审定入库')
  await expect(app.locator('#library-title')).toHaveText('最新原稿')
  await back.click()
  await checkReturn()
  await card.getByText('查看稿件快照').click()
  await expect(card.getByText('旧稿 目标',{exact:true})).toBeVisible()

  await edit()
  await expect(body).toHaveValue('修订后的正文')
  await back.click()
  await checkReturn()
  await edit()
  await body.fill('放弃此修改')
  await back.click()
  await click('确定')
  await checkReturn()
  await edit()
  await expect(body).toHaveValue('修订后的正文')
  await click('改存为草稿')
  await expect(app.locator('#library-title')).toHaveText('最新原稿')
  await back.click()
  await checkReturn()
  await edit()
  await app.locator('#studio-context').selectOption('b')
  await click('内容库')
  await click('查看详情与预览')
  await expect(app.locator('#library-title')).toHaveText('北岸原稿')
  await expect(back).toHaveCount(0)
  await click('打开编辑')
  await expect(body).toHaveValue('北岸正文')
  await expect(back).toHaveCount(0)
  expect(errors).toEqual([])
})
