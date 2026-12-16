import { expect, test } from './session.ts'

const id = '11111111-1111-4111-8111-111111111111'
const project={id,title:'场馆借还',prompt:'场馆借还',revision:1,activeId:'b',activeNumber:2,createdAt:1,updatedAt:3}
const versions=['b','a'].map((id,i)=>({id,number:2-i,notes:'本版说明',createdAt:2-i,verification:null,
  files:{html:'<input aria-label="测试输入">',js:'',css:''},scenario:null,previousScenario:null}))
const blueprint={goal:'登记借单',steps:['填写数量'],checks:['成功保存借单'],limits:[],storage:'本地',questions:[]}
const jobs=['a','b'].map((id,i)=>({ id,kind:'build',baseId:i?'a':null,status:'complete',
  instruction:'维护库存',notes:'建立借单',blueprint,events:[],createdAt:i+1,
  plan:i ? '保存借单\n验收 · 超额归还时拒绝写入\n验收 · 部分归还后总量正确\n验收 · 可看保存日期\n请优先采纳我的反馈：暂不展示保存日期'
    :'登记\n验收 · 查看初版数据' }))
const workspace={project,jobs,versions,active:versions[0],data:{revision:0,values:{}}}

test.beforeEach(async({page,isMobile})=>{
  if(isMobile)await page.setViewportSize({width:320,height:760})
  await page.route('**/workspace',route=>route.fulfill({json:workspace}))
  await page.route('**/versions/a',route=>route.fulfill({json:versions[1]}))
  await page.route('**/versions/*/verification',route=>route.fulfill({json:{...route.request().postDataJSON(),at:Date.now()}}))
  await page.goto('/projects/'+id)
})

test('逐项核对批准正文，只有未达到项进入对话，切换历史版本互不污染',async({page})=>{
  const btn=(name:string)=>page.getByRole('button',{name,exact:true})
  const chat=async()=>{if(await page.locator('.mobile-modes').isVisible())await btn('对话').click()}
  const verify=page.getByRole('region',{name:'核对已批准方案'})
  const mark=(i:number)=>verify.getByLabel('原方案第 '+i+' 项核对结果')
  const text=page.getByLabel('继续描述需求')
  const writes:string[]=[]
  page.on('request',r=>{if(r.method()==='POST')writes.push(r.url())})
  await expect(btn('目标')).toBeVisible()
  await chat()
  await text.fill('保留我之前的草稿')
  await btn('核对原方案 · 3 项').click()
  await expect(verify).toContainText('超额归还时拒绝写入')
  await expect(verify).not.toContainText('初版数据')
  await expect(verify).not.toContainText('成功保存借单')
  await mark(1).selectOption('已达到')
  await mark(2).selectOption('未达到')
  await mark(3).selectOption('范围已调整')
  expect(await verify.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true)
  await btn('将 1 项差距带到对话').click()
  await expect(text).toBeFocused()
  await expect(text).toHaveValue(/^保留我之前的草稿[\s\S]+第 2 版[\s\S]*部分归还后总量正确/)
  expect(await text.inputValue()).not.toMatch(/超额归还|保存日期|成功保存借单|初版数据/)
  await page.reload()
  await btn('目标').click()
  await expect(mark(2)).toHaveValue('未达到')
  await expect(page.getByRole('checkbox',{name:'成功保存借单'})).not.toBeChecked()
  await page.getByLabel('版本历史',{exact:true}).click()
  await page.locator('.history-entry').filter({hasText:'版本 1'}).click()
  await btn('目标').click()
  await expect(verify).toContainText('查看初版数据')
  await expect(mark(1)).toHaveValue('待核对')
  await mark(1).selectOption('未达到')
  await expect(btn('将 1 项差距带到对话')).toHaveCount(0)
  expect(writes).toEqual([])
})
