import type { Page } from '@playwright/test'
import { serve } from '../../server/http.ts'
import { provider } from '../../server/provider.ts'
import { isolated } from '../support/db.ts'
import { expect, test as base } from './session.ts'

const test=base.extend({
  baseURL:async({},use)=>{
    const db=await isolated()
    const close=await serve(db.store,provider('disabled'),'127.0.0.1',0,false,{trials:true})
    try {
      await use('http://127.0.0.1:'+close.port)
    } finally {
      await close()
      await db.drop(true)
    }
  },
})

async function loseReply(page:Page) {
  const ids:string[]=[]
  await page.route('**/api/projects/from-example',async route=>{
    ids.push(route.request().postDataJSON().id)
    if (ids.length>1) return route.continue()
    const response=await route.fetch()
    expect(response.status()).toBe(201)
    await route.abort()
  })
  await page.goto('/')
  return ids
}

test('体验保存响应丢失，关闭前可查看结果，无需重试',async({page,isMobile})=>{
  if (isMobile) await page.setViewportSize({width:320,height:520})
  await page.emulateMedia({colorScheme:'dark'})
  const ids=await loseReply(page)
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await click('体验社区维修站')
  await click('保存为项目')
  await click('创建并打开')
  await click('结束体验')
  const decision=page.getByRole('alertdialog')
  await expect(decision).toContainText('不会撤销保存')
  expect(await decision.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
  await click('返回保存')
  await page.keyboard.press('Escape')
  await expect(decision).toContainText('项目可能已创建')
  await click('查看保存结果')
  await expect(page).toHaveURL('/projects/'+ids[0])
  expect(ids).toHaveLength(1)
})

for (const fresh of [false,true]) {
  test('示例响应丢失后重试可'+(fresh?'另建空白副本':'打开上次编辑的项目'),async({page})=>{
    const ids=await loseReply(page)
    const picker=page.getByRole('button',{name:'试用已生成应用'})
    await picker.click()
    await page.getByRole('button',{name:/发稿清单/}).click()
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('重试')
    const list=async()=> (await (await page.request.get('/api/projects')).json()).projects
    const original=(await list()).find((p:{id:string})=>p.id===ids[0])
    const edit=await page.request.patch('/api/projects/'+ids[0],{data:{revision:original.revision,title:'后来修改的标题'}})
    expect(edit.ok()).toBe(true)
    await page.reload()
    await picker.click()
    const resume=page.getByRole('button',{name:/发稿清单.*重试上次请求/})
    await expect(resume).toBeVisible()
    expect(ids).toHaveLength(1)
    await (fresh?page.getByRole('button',{name:'另建空白副本'}):resume).click()
    await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
    expect(ids).toHaveLength(fresh?2:1)
    if (fresh) expect(ids[1]).not.toBe(ids[0])
    await expect(page).toHaveURL('/projects/'+ids.at(-1))
    expect(await list()).toContainEqual(expect.objectContaining({id:ids[0],title:'后来修改的标题'}))
  })
}
