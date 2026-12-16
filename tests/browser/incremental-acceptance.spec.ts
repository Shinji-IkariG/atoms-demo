import { expect, test } from './session.ts'
import type { Scenario } from '../../shared/checks.ts'

const base:Scenario = {
  name:'登记器材', reopen:{input:'#name', target:'#saved'},
  steps:[
    { action:'fill', selector:'#name', value:'画架甲' },
    { action:'click', selector:'#save', value:'' },
    { action:'contains', selector:'#saved', value:'画架甲' },
  ],
}
const revised:Scenario = {
  ...base, name:'核对外借清单',
  steps:[...base.steps,
    { action:'click', selector:'#lend', value:'' },
    { action:'click', selector:'#loans', value:'' },
    { action:'contains', selector:'#out', value:'画架甲' },
  ],
}
const files = {
  html:'<input id="name"><button id="save">登记</button><p id="saved"></p><button id="lend">借出</button><button id="loans">外借清单</button><output id="out" hidden></output>',
  css:'',
  js:`const el=id=>document.getElementById(id)
      el('saved').textContent=appStore.get('asset','')
      el('save').onclick=()=>{const name=el('name').value;if(appStore.set('asset',name))el('saved').textContent=name}
      el('lend').onclick=()=>{appStore.set('loan',el('saved').textContent)}
      el('loans').onclick=()=>{el('out').hidden=false;el('out').textContent=appStore.get('loan','')}`,
}

for (const mode of ['本轮新增','沿用上版','仅有历史'] as const) {
  test('大项目追改的独立检查 · '+mode,async({page,isMobile})=>{
    if (isMobile) await page.setViewportSize({width:320,height:760})
    const id = '11111111-1111-4111-8111-111111111111'
    const project = {id,title:'器材管理',prompt:'管理器材',activeId:'b',revision:3,activeNumber:2,createdAt:1,updatedAt:2}
    const notes = mode==='沿用上版' ? '沿用上版操作，本次改动请手动核对。 增加外借清单。' : '增加外借清单。'
    const active = {id:'b',number:2,createdAt:2,notes,files,verification:null,
      scenario:mode==='沿用上版'?base:mode==='本轮新增'?revised:null,
      previousScenario:mode==='沿用上版'?null:base}
    const versions = [active,{...active,id:'a',number:1,scenario:base,previousScenario:null}]
    const jobs = ['a','b'].map((id,i)=>({id,baseId:i?'a':null,kind:'build',instruction:'登记器材',status:'complete',notes,events:[],createdAt:i+1}))
    await page.route('**/workspace',route=>route.fulfill({json:{project,active,versions,jobs,data:{revision:0,values:{}}}}))
    await page.route('**/versions/b/verification',route=>route.fulfill({json:{...route.request().postDataJSON(),at:Date.now()}}))
    const done = page.waitForRequest('**/versions/b/verification')
    await page.goto('/projects/'+id)
    const report = (await done).postDataJSON()
    const step = active.scenario?.steps.length ?? 0
    expect(report).toMatchObject({
      desktop:{result:'ok',step},mobile:{result:'ok',step},
      previous:active.previousScenario?{result:'ok',step:3,wrote:true}:null,
      reopen:active.scenario?'ok':null,
    })
    const notice=page.getByRole('button',{name:'打开 v2 检查记录'})
    await expect(notice).toContainText(mode==='仅有历史'?'仅回归上版步骤':'所列步骤与重开通过')
    await notice.click()
    const panel=page.locator('.check-panel')
    if (mode==='沿用上版') await expect(panel).toContainText('本次改动请手动核对')
    else await expect(panel).toContainText('沿用上一版步骤 · 桌面')
    if (mode==='本轮新增') await expect(panel.getByText('核对外借清单 · 6 步通过')).toHaveCount(2)
  })
}
