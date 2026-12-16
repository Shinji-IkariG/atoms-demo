import { randomUUID } from 'node:crypto'
import { compose, expect, test } from './session.ts'

for (const kind of ['build','plan','legacy']) {
  test('确认前保留计划，确认后只传最终内容 ' + kind, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width:320, height:780 })
    await page.goto('/')
    await compose(page).fill('测试计划')
    await page.getByRole('button', { name:'创建草稿' }).click()
    await expect(page.getByLabel('需求描述')).toBeVisible()
    const id = randomUUID()
    const jobs = '/api' + new URL(page.url()).pathname + '/jobs'
    const plan = await page.request.post(jobs, { data:{
      id, kind:'plan', instruction:'调整列表', selection:'#list', baseId:null,
    } })
    expect(plan.ok()).toBe(true)
    await expect.poll(async () => {
      const response = await page.request.get(jobs + '/' + id)
      expect(response.ok()).toBe(true)
      return response.json()
    }).toMatchObject({ id, kind:'plan', status:'complete' })

    let revision:number | undefined
    const posts:unknown[] = []
    page.on('request', r => {
      if (r.method() === 'POST' && r.url().endsWith('/jobs')) posts.push(r.postDataJSON())
    })
    await page.route('**/api/projects/*/workspace', async route => {
      const response = await route.fetch()
      const json = await response.json()
      revision = json.project.revision
      const source = json.jobs.find((job:{ id:string }) => job.id === id)
      expect(source).toBeDefined()
      Object.assign(source, {
        kind:kind === 'legacy' ? 'plan' : kind, notes:'旧计划',
        blueprint:kind === 'legacy' ? null : {
          goal:'原目标', steps:['添加'], storage:'本地', limits:[], checks:['可添加'],
          questions:kind === 'build' ? [
            { question:'排序', choices:['时间','名称'] }, { question:'分类', choices:['标签','目录'] },
          ] : [],
        },
      })
      await route.fulfill({ response, json })
    })
    async function reloadPlan() {
      await page.reload()
      if (kind === 'build') {
        const dialog = page.getByRole('dialog', { name:'确认初步方案' })
        await expect(dialog).toBeVisible()
        await expect(dialog.locator('legend')).toHaveText(['排序', '分类'])
        await dialog.getByRole('button', { name:'稍后' }).click()
        await expect(dialog).toBeHidden()
        expect(posts).toHaveLength(0)
      }
    }
    await reloadPlan()
    const editor = page.getByLabel('编辑计划')
    const confirm = page.getByRole('button', { name:'确认构建' })
    const extra = page.getByLabel('继续描述需求')
    await expect(editor).toHaveValue(kind === 'legacy' ? '旧计划' : /原目标/)
    await editor.fill('新目标')
    if (kind === 'build') {
      await page.getByRole('button', { name:'时间', exact:true }).click()
      await expect(confirm).toBeDisabled()
      await page.getByLabel('自定义答案 2').fill('按颜色')
    }
    await expect(confirm).toBeEnabled()
    if (kind === 'build') {
      await extra.fill('长'.repeat(6001))
      await expect(page.getByRole('alert')).toContainText('6000')
      await expect(page.getByRole('button', { name:'补充到计划' })).toBeDisabled()
      await page.getByRole('button', { name:'放弃计划' }).click()
      await extra.fill('独立草稿')
      await page.getByRole('button', { name:'恢复计划和补充' }).click()
      await expect(page.getByRole('dialog', { name:'确认初步方案' })).toBeHidden()
      await expect(extra).toHaveValue('长'.repeat(6001))
    }
    await extra.fill('补充内容')
    await reloadPlan()
    await expect(extra).toHaveValue('补充内容')
    await expect(confirm).toBeDisabled()
    if (kind === 'build') {
      await page.getByRole('button', { name:'放弃计划' }).click()
      await expect(extra).toHaveValue('独立草稿')
      await page.getByRole('button', { name:'恢复计划和补充' }).click()
      await expect(page.getByRole('dialog', { name:'确认初步方案' })).toBeHidden()
      await expect(page.getByText('有未发送的草稿', { exact:true })).toBeVisible()
      const bring = page.getByRole('button', { name:'带入草稿' })
      await bring.click()
      await bring.click()
      await expect(extra).toHaveValue('补充内容\n\n独立草稿')
      await extra.fill('补充内容')
      await extra.press('Control+Enter')
    } else await page.getByRole('button', { name:'补充到计划' }).click()
    await expect(editor).toHaveValue('新目标')
    await expect(extra).toHaveValue('')
    await expect(page.getByLabel('已合入的反馈')).toHaveValue('补充内容')
    const final = '新目标' + (kind === 'build' ? '\n排序：时间\n分类：按颜色' : '') + '\n请优先采纳我的反馈：补充内容'
    await page.locator('.plan-review summary').click()
    expect(await page.locator('.plan-review p').textContent()).toBe(final)
    expect(await page.locator('.thread').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(posts).toEqual([])
    const accepted = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(jobs))
    await confirm.click()
    const response = await accepted
    expect(response.ok()).toBe(true)
    expect(await response.json()).toMatchObject({ kind:'build', id:response.request().postDataJSON().id })
    if (isMobile) await expect(page.getByRole('button', { name:'对话', exact:true })).not.toContainText('待确认')
    expect(posts).toEqual([{
      id:expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      kind:'build', proposalId:id, instruction:'调整列表', selection:'#list', baseId:null, revision, plan:final,
    }])
  })
}

test('保存代码后可查看旧计划草稿并手动追加到当前输入', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:780 })
  await page.goto('/')
  await compose(page).fill('保存测试')
  await page.getByLabel('开始构建').click()
  const frame = page.frameLocator('iframe[title="应用预览"]')
  await expect(frame.locator('h1')).toHaveText('测试页')
  const id = randomUUID()
  let posts = 0
  page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/jobs')) posts++ })
  await page.route('**/api/projects/*/{workspace,edits}', async route => {
    const response = await route.fetch()
    const json = await response.json()
    json.jobs.splice(1, 0, { ...json.jobs[0], id, baseId:json.jobs[0].id, kind:'plan', blueprint:{
      goal:'原目标', steps:['添加'], storage:'本地', limits:[], checks:['可添加'],
      questions:[{ question:'排序', choices:['时间','名称'] }],
    } })
    await route.fulfill({ response, json })
  })
  await page.reload()
  await page.getByLabel('编辑计划').fill('修订目标')
  await page.getByLabel('自定义答案 1').fill('按颜色')
  const input = page.getByLabel('继续描述需求')
  await input.fill('添加图标')
  if (isMobile) await page.getByRole('button', { name:'工作区', exact:true }).click()
  await page.getByRole('button', { name:'代码', exact:true }).click()
  await page.getByLabel('源代码').press('Control+End')
  await page.keyboard.insertText('<p>手动修改</p>')
  await page.getByText('保存版本', { exact:true }).click()
  await expect(frame.locator('p').filter({ hasText:'手动修改' })).toBeVisible()
  if (isMobile) await page.getByRole('button', { name:'对话', exact:true }).click()
  await expect(page.getByText('确认构建')).toHaveCount(0)
  await page.getByText('查看计划', { exact:true }).click()
  const draft = '修订目标\n排序：按颜色\n添加图标'
  await expect(page.locator('.old-plan')).toContainText(draft)
  const bring = page.getByText('带回输入框')
  await input.fill('字'.repeat(6000))
  await bring.click()
  await expect(input).toHaveValue('字'.repeat(6000))
  await expect(page.getByRole('alert')).toContainText('6000')
  await input.fill('保留输入')
  await bring.click()
  await bring.click()
  await expect(input).toHaveValue('保留输入\n\n' + draft)
  expect(posts).toBe(0)
})
