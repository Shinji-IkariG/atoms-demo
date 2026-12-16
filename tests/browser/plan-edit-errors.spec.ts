import { expect, test } from './session.ts'

for (const action of ['批准并构建','按反馈重拟']) {
  test('长方案正文就地报错，修正后' + action, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width:320, height:568 })
    const errors:string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    const id = '11111111-1111-4111-8111-111111111111'
    const project = { id, title:'书架', prompt:'书架', revision:1, activeId:null, createdAt:1, updatedAt:2 }
    const blueprint = { goal:'整理书架', storage:'本地', limits:[], checks:['能查询'],
      steps:Array.from({ length:12 }, (_,i) => '整理第' + (i+1) + '层的书目并按类别建立检索目录'),
      questions:[{ question:'排序依据', choices:['书名','作者'] }] }
    const job = { id:'a', kind:'plan', status:'complete', instruction:'书架', notes:'方案', baseId:null, createdAt:1, events:[], blueprint }
    await page.route('**/workspace', route => route.fulfill({ json:{
      project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
    } }))
    await page.route('**/projects/*/jobs', route => route.fulfill({ json:{ ...job, ...route.request().postDataJSON() } }))
    await page.goto('/projects/' + id)
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    const button = (name:string) => dialog.getByRole('button', { name, exact:true })
    const approve = button('批准并构建')
    const revise = button('按反馈重拟')
    await button('书名').click()
    await expect(approve).toBeEnabled()
    await expect(revise).toBeEnabled()
    const toggle = dialog.locator('.review-source summary')
    await toggle.click()
    const source = dialog.getByLabel('方案正文')
    await source.fill('')
    const alert = dialog.getByRole('alert')
    await expect(alert).toBeInViewport({ ratio:1 })
    await expect(source).toBeFocused()
    await expect(source).toBeInViewport()
    await expect(source).toHaveAccessibleDescription(/填写方案正文/)
    await expect(source).toHaveAttribute('aria-invalid','true')
    await expect(approve).toBeDisabled()
    await expect(revise).toBeDisabled()
    await toggle.click()
    await expect(alert).toBeVisible()
    await toggle.click()
    await source.fill('按书名生成索引')
    await expect(alert).toHaveCount(0)
    await expect(source).toHaveAccessibleDescription('')
    await expect(source).toHaveAttribute('aria-invalid','false')
    await expect(approve).toBeEnabled()
    await expect(revise).toBeEnabled()
    const sent = page.waitForRequest('**/projects/*/jobs')
    await button(action).click()
    const payload = (await sent).postDataJSON()
    expect(payload.kind).toBe(action === '批准并构建' ? 'build' : 'plan')
    expect(payload.plan ?? payload.instruction).toContain('按书名生成索引\n排序依据：书名')
    expect(errors).toEqual([])
  })
}
