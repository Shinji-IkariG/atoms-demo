import { expect, test } from './session.ts'

for (const [reopen, result] of [
  ['ok', '所列步骤与重开通过'],
  ['not-written', '检查有提醒 · 重开有提醒'],
  [null, '所列步骤通过 · 未验证重开'],
] as const) {
  test('切换版本时自动检查与人工勾选各自保留 · ' + result, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width:320, height:760 })
    const id = '11111111-1111-4111-8111-111111111111'
    const project = { id, title:'清单', prompt:'清单', activeId:'b', activeNumber:2, revision:2, createdAt:1, updatedAt:2 }
    const blueprint = { goal:'记录物品', steps:['输入名称'], checks:['新增物品','删除物品'], storage:'本地', limits:[], questions:[] }
    const jobs = ['a','b'].map((id,i) => ({ id, baseId:i ? 'a' : null, kind:'build', status:'complete',
      instruction:'记录物品', blueprint, events:[], createdAt:i+1 }))
    const files = {
      html:'<input id="item"><button id="save">保存</button><p id="saved"></p>', css:'',
      js:`const el = id => document.getElementById(id)
          el('saved').textContent = appStore.get('item','')
          el('save').onclick = () => {
            const name = el('item').value
            ${reopen === 'not-written' ? '' : "appStore.set('item',name)"}
            el('saved').textContent = name
          }`,
    }
    const scenario = { name:'新增物品', reopen:reopen ? { input:'#item', target:'#saved' } : null, steps:[
      { action:'fill', selector:'#item', value:'铅笔' },
      { action:'click', selector:'#save', value:'' },
      { action:'contains', selector:'#saved', value:'铅笔' },
    ] }
    const active = { id:'b', number:2, createdAt:2, notes:'新增', files, scenario, previousScenario:null, verification:null }
    const old = { ...active, id:'a', number:1, createdAt:1, scenario:null }
    await page.route('**/workspace', route => route.fulfill({ json:{ project, jobs, active, versions:[active,old], data:{ revision:0, values:{} } } }))
    await page.route('**/versions/a', route => route.fulfill({ json:old }))
    const runs:string[] = []
    await page.route('**/versions/*/verification', route => {
      const version = route.request().url().endsWith('/b/verification') ? active : old
      runs.push(version.id)
      const verification = { ...route.request().postDataJSON(), at:Date.now() }
      Object.assign(version, { verification })
      return route.fulfill({ json:verification })
    })
    const submitted = page.waitForRequest('**/versions/b/verification')
    await page.goto('/projects/' + id)
    expect((await submitted).postDataJSON()).toMatchObject({ reopen, desktop:{ result:'ok' }, mobile:{ result:'ok' } })

    async function inspect(number:number, label:string, checked:boolean) {
      for (const name of ['检查','目标']) {
        await page.getByRole('button', { name, exact:true }).click()
        await expect(page.getByRole('heading', { name:new RegExp('^版本 ' + number + '.*' + name) })).toBeVisible()
        const summary = page.getByRole('group', { name:'最近自动检查 · ' + label, exact:true })
        await expect(summary).toBeVisible()
        await expect(summary).toHaveAccessibleDescription(/只检查页面显示和列出的操作，未核对真实数据。需求是否满足，请逐项人工验收/)
        if (number === 2 && reopen === 'not-written')
          await expect(summary).toHaveAccessibleDescription(/没有找到试写记录/)
        expect(await summary.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      }
      await expect(page.getByRole('heading', { name:'人工验收 · ' + Number(checked) + ' / 2' })).toBeVisible()
      await expect(page.getByRole('checkbox', { name:'新增物品' })).toBeChecked({ checked })
      await expect(page.getByRole('checkbox', { name:'删除物品' })).not.toBeChecked()
    }
    await inspect(2, result, false)
    await page.getByRole('checkbox', { name:'新增物品' }).check()
    await inspect(2, result, true)
    await page.getByLabel('版本历史', { exact:true }).click()
    await page.locator('.history-entry').filter({ hasText:'版本 1' }).click()
    await inspect(1, '页面可见 · 交互未测 · 未验证重开', false)
    await page.getByRole('button', { name:'返回当前', exact:true }).click()
    await inspect(2, result, true)
    expect(runs).toEqual(['b','a'])
  })
}
