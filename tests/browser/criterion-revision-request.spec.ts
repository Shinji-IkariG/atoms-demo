import { expect, test } from './session.ts'

const id='22222222-2222-4222-8222-222222222222'
const requirement='撤销预约后'+ '可预约时段'.repeat(140)+'应恢复原有名额'
const plans=['验收 · 可查看旧日历',
  ['保存预约',requirement,'导出日历','设置提醒'].map(item=>'验收 · '+item).join('\n')]
const jobs=plans.map((plan,i)=>({
  id:i?'b':'a',kind:'build',baseId:i?'a':null,status:'complete',instruction:'管理预约',
  notes:'预约日历',events:[],createdAt:i+1,plan,
  blueprint:{goal:'管理预约',steps:['选择时段'],checks:['查看预约'],limits:[],storage:'本地',questions:[]},
}))
const versions=jobs.map(({id,createdAt})=>({id,number:createdAt,createdAt,notes:'预约日历',verification:null,
  files:{html:'<input aria-label="时段">',js:'',css:''},scenario:null,previousScenario:null})).reverse()
const project={id,title:'预约日历',prompt:'预约日历',revision:1,activeId:'b',activeNumber:2,createdAt:1,updatedAt:3}

test('按原项号追改，保留已通过流程和草稿，重复带入与超长均不发送',async({page,isMobile})=>{
  if(isMobile)await page.setViewportSize({width:320,height:760})
  const posts:string[]=[]
  await page.route('**/api/**',route=>{
    if(route.request().method()==='POST'){
      posts.push(route.request().url())
      return route.fulfill({json:{}})
    }
    return route.continue()
  })
  await page.route('**/workspace',route=>route.fulfill({json:{project,jobs,versions,active:versions[0],data:{revision:0,values:{}}}}))
  await page.route('**/versions/a',route=>route.fulfill({json:versions[1]}))
  await page.route('**/versions/*/verification',route=>route.fulfill({json:{...route.request().postDataJSON(),at:Date.now()}}))
  await page.goto('/projects/'+id)
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  const draft=page.getByLabel('继续描述需求')
  const panel=page.getByRole('region',{name:'核对已批准方案'})
  const mark=(i:number)=>panel.getByLabel('原方案第 '+i+' 项核对结果')
  const insert=button('将 1 项差距带到对话')
  async function bringToChat(){
    await insert.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
    await insert.click()
  }
  const review=button('核对原方案 · 4 项')
  if(isMobile)await button('对话').click()
  await expect(review).toBeVisible()
  const full='预约'.repeat(2900)
  await draft.fill(full)
  await review.click()
  await mark(1).selectOption('已达到')
  await mark(3).selectOption('范围已调整')
  await expect(insert).toHaveCount(0)
  await mark(2).selectOption('未达到')
  expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
  await bringToChat()
  await expect(draft).toHaveValue(full)
  await expect(page.getByRole('alert')).toContainText('输入框内容较长')
  await button('关闭错误').click()
  if(isMobile)await button('对话').click()
  await draft.fill('保留周视图')
  await review.click()
  await bringToChat()
  await expect(draft).toBeFocused()
  const value=await draft.inputValue()
  expect(value).toMatch(/^保留周视图\n\n请按第 2 版/)
  expect(value).toContain('原方案第 2 项：'+requirement)
  expect(value).toContain('保留现有数据和其他功能')
  expect(value).toContain('原方案第 1 项已通过的流程不变')
  expect(value).not.toMatch(/保存预约|导出日历|设置提醒|旧日历/)
  await review.click()
  await bringToChat()
  await expect(draft).toHaveValue(value)
  await page.getByLabel('版本历史',{exact:true}).click()
  await page.locator('.history-entry').filter({hasText:'版本 1'}).click()
  await button('目标').click()
  await expect(panel).toContainText('可查看旧日历')
  await expect(mark(1)).toHaveValue('待核对')
  await mark(1).selectOption('未达到')
  await expect(insert).toHaveCount(0)
  expect(posts).toEqual([])
})
