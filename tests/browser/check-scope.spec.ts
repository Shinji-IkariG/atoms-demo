import { expect, test } from './session.ts'

for (const [mode, label] of [
  ['ok','所列步骤与重开通过'],
  ['inconclusive','所列步骤通过 · 重开待确认'],
  [null,'所列步骤通过 · 未验证重开'],
] as const) {
  test('自动检查与人工验收分开显示 · ' + label, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width:320, height:760 })
    const id = '11111111-1111-4111-8111-111111111111'
    const project = { id,title:'书目',prompt:'书目',activeId:'a',revision:1,activeNumber:1,createdAt:1,updatedAt:1 }
    const blueprint = { goal:'添加图书',steps:['输入书名'],checks:['书名显示正确','重复书名有提示'],limits:[],storage:'本地',questions:[] }
    const jobs = [{ id:'a',kind:'build',status:'complete',baseId:null,instruction:'添加图书',blueprint,events:[],createdAt:1 }]
    const files = {
      html:'<input id="book"><button id="add">添加</button><p id="saved"></p>',css:'',
      js:`const el=id=>document.getElementById(id)
          el('saved').textContent=appStore.get('book','')
          el('add').onclick=()=>{
            const title=el('book').value
            ${mode==='inconclusive' ? "if(title!=='图册')return" : ''}
            if(appStore.set('book',title))el('saved').textContent=title
          }`,
    }
    const scenario = { name:'添加图书',reopen:mode ? {input:'#book',target:'#saved'} : null,steps:[
      {action:'fill',selector:'#book',value:'图册'},
      {action:'click',selector:'#add',value:''},
      {action:'contains',selector:'#saved',value:'图册'},
    ] }
    const active = { id:'a',number:1,createdAt:1,notes:'添加图书',files,scenario,previousScenario:null,verification:null }
    await page.route('**/workspace',route=>route.fulfill({json:{project,active,versions:[active],jobs,data:{revision:0,values:{}}}}))
    await page.route('**/versions/a/verification',route=>route.fulfill({json:{...route.request().postDataJSON(),at:Date.now()}}))
    const request = page.waitForRequest('**/versions/a/verification')
    await page.goto('/projects/'+id)
    expect((await request).postDataJSON().reopen).toBe(mode)
    const notice = page.getByRole('button',{name:'打开 v1 检查记录'})
    await expect(notice).toContainText('通过')
    if (mode==='inconclusive') await expect(page.locator('.check-notice')).toHaveClass(/issue/)
    await notice.click()
    for (const selector of ['.check-panel','.intent-view']) {
      if (selector==='.intent-view') await page.getByRole('button',{name:'目标',exact:true}).click()
      const panel = page.locator(selector)
      await expect(panel).toContainText(label)
      await expect(panel).toContainText('请逐项人工验收')
      expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
    }
    const intent = page.locator('.intent-view')
    await expect(intent).toContainText('还有 2 项待核对')
    await intent.getByRole('checkbox').first().check()
    await expect(intent).toContainText('还有 1 项待核对')
    await expect(intent).toContainText(label)
  })
}
