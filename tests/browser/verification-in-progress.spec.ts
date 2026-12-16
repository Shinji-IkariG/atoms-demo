import { expect, test } from './session.ts'

for (const mode of ['有步骤','无场景','检查中回看','切到后台中断'] as const) {
  test('目标页自动检查与人工验收 · ' + mode, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width:320, height:760 })
    const id = '11111111-1111-4111-8111-111111111111'
    const project = { id, title:'书架', prompt:'书架', activeId:'b', activeNumber:2, revision:2, createdAt:1, updatedAt:2 }
    const blueprint = { goal:'浏览书架', steps:['打开书架'], checks:['核对书名'], limits:[], storage:'本地', questions:[] }
    const scenario = mode === '无场景' ? null : { name:'查看', steps:[{ action:'click', selector:'#show', value:'' },{ action:'contains', selector:'#list', value:'图册' }] }
    const versions = ['b','a'].map((id,i) => ({ id, number:2-i, notes:'完成', createdAt:2-i, verification:null,
      files:{ html:'<button id="show">书架</button><p id="list"></p>', js:"document.querySelector('#show').onclick=()=>document.querySelector('#list').textContent='图册'", css:'' }, scenario, previousScenario:null }))
    const jobs = versions.map(({id,createdAt}) => ({ id, createdAt, kind:'build', status:'complete', baseId:null,
      instruction:'书架', events:[], blueprint }))
    await page.route('**/workspace', route => route.fulfill({ json:{ project, active:versions[0], versions, jobs, data:{ revision:0, values:{} } } }))
    await page.route('**/versions/a', route => route.fulfill({ json:versions[1] }))
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await page.route('**/versions/*/verification', async route => {
      await gate
      await route.fulfill({ json:{ ...route.request().postDataJSON(), at:Date.now() } })
    })
    const request = page.waitForRequest('**/versions/b/verification')
    await page.goto('/projects/' + id)
    await request
    const open = page.getByRole('button',{ name:'目标', exact:true })
    await open.click()
    const panel = page.locator('.intent-view')
    const progress = panel.getByText('自动检查中…')
    const empty = panel.getByText('暂无浏览器检查记录')
    await expect(progress).toBeVisible()
    await expect(empty).toBeHidden()
    await panel.getByRole('button',{ name:'对照版本 2 的 1 项人工验收' }).click()
    await expect(panel.getByRole('heading',{ name:/人工验收/ })).toBeFocused()
    await panel.getByRole('checkbox').check()
    await expect(panel.getByText('人工验收清单已全部勾选')).toBeVisible()
    if (mode === '切到后台中断') {
      await page.evaluate(() => {
        Object.defineProperty(document,'hidden',{ value:true, configurable:true })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await expect(progress).toBeHidden()
      await expect(empty).toBeVisible()
      release()
    }
    if (mode === '切到后台中断' || mode === '检查中回看') {
      const historical = mode === '检查中回看' ? page.waitForRequest('**/versions/a/verification') : null
      await page.getByLabel('版本历史',{ exact:true }).click()
      await page.locator('.history-entry').filter({ hasText:'版本 1' }).click()
      await open.click()
      await historical
      await expect(panel.getByText('版本 1 · 目标')).toBeVisible()
      await expect(progress).toBeHidden()
      await expect(empty).toBeVisible()
      await expect(panel.getByRole('checkbox')).not.toBeChecked()
      await expect(panel.getByRole('button',{ name:'对照版本 1 的 1 项人工验收' })).toBeVisible()
      if (historical) {
        release()
        await expect(panel.getByText(/所列步骤通过/)).toBeVisible()
      }
    } else {
      release()
      await expect(progress).toBeHidden()
      await expect(panel.getByText(mode === '无场景' ? /页面可见 · 交互未测/ : /所列步骤通过 · 未验证重开/)).toBeVisible()
      await expect(panel.getByRole('checkbox')).toBeChecked()
    }
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  })
}
