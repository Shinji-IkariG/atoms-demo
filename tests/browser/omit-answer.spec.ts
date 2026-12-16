import { expect, test } from './session.ts'

const requestId = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)

test.beforeEach(async ({ page }) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const project = { id, title:'清单', prompt:'清单', revision:1, activeId:null, createdAt:1, updatedAt:2 }
  const blueprint = { goal:'清单', steps:['添加','删除'], checks:['可添加'], storage:'本地', limits:[],
    questions:[{ question:'删除方式', choices:['永久','回收站'] }, { question:'排序', choices:['时间','名称'] }] }
  const job = { id:'a', kind:'plan', status:'complete', instruction:'清单', notes:'计划', baseId:null, createdAt:1, events:[], blueprint }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  await page.route('**/projects/*/jobs', route => route.fulfill({ json:{ ...job, ...route.request().postDataJSON() } }))
  await page.goto('/projects/' + id)
  await page.getByRole('dialog', { name:'确认初步方案' }).getByRole('button', { name:'稍后' }).click()
})

test('移除和找回问答保留原序号，构建与预览一致', async ({ page }) => {
  const keep = page.getByLabel('保留第 1 题及答案')
  const build = page.getByRole('button', { name:'确认构建' })
  await page.getByLabel('继续描述需求').fill('键盘操作')
  await page.locator('.plan-add').click()
  await expect(keep).toHaveCount(0)
  await expect(build).toBeDisabled()
  await page.getByLabel('保留执行步骤2').uncheck()
  await keep.uncheck()
  await page.getByText('去回答第 2 题').click()
  await expect(page.getByRole('group', { name:/排序/ })).toBeFocused()
  await keep.check()
  await page.getByLabel('自定义答案 1').fill('旧'.repeat(6000))
  await keep.uncheck()
  await page.reload()
  await page.getByRole('dialog', { name:'确认初步方案' }).getByRole('button', { name:'稍后' }).click()
  await expect(page.getByText('本次未包含 1 组问答')).toBeVisible()
  await keep.check()
  await expect(page.getByLabel('自定义答案 1')).toHaveValue('旧'.repeat(6000))
  await keep.uncheck()
  await page.getByRole('button', { name:'时间', exact:true }).click()
  const scope = '仅以以下范围为准，未保留的要求已取消，改写项替代原要求。\n1. 添加\n验收 · 可添加'
  await expect(page.getByLabel('编辑计划')).toHaveValue(scope)
  await expect(page.getByLabel('已合入的反馈')).toHaveValue('键盘操作')
  const final = scope + '\n排序：时间\n请优先采纳我的反馈：键盘操作'
  await page.getByText(/核对提交内容/).click()
  expect(await page.locator('.plan-review p').textContent()).toBe(final)
  const request = page.waitForRequest('**/projects/*/jobs')
  await build.click()
  expect((await request).postDataJSON()).toEqual({
    id:requestId,
    kind:'build', instruction:'清单', proposalId:'a', baseId:null, revision:1, plan:final,
  })
})

test('手改后移除的问答不会随历史草稿带回或重新拟定', async ({ page }) => {
  await page.getByLabel('编辑计划').fill('仅添加')
  await page.getByLabel('自定义答案 1').fill('过时回答')
  await page.getByLabel('保留第 1 题及答案').uncheck()
  await page.getByLabel('自定义答案 2').fill('名称')
  await page.getByRole('button', { name:'放弃计划' }).click()
  await page.getByText('查看计划', { exact:true }).click()
  await page.getByRole('button', { name:'带回输入框' }).click()
  await expect(page.getByLabel('继续描述需求')).toHaveValue('仅添加\n排序：名称')
  await page.getByRole('button', { name:'恢复计划和补充' }).click()
  const instruction = '请基于以下范围、已答内容和修改意见重新拟定首版方案，优先满足修改意见。\n仅添加\n排序：名称'
  await expect(page.getByLabel('保留第 1 题及答案')).not.toBeChecked()
  await page.locator('.revision-review summary').click()
  expect(await page.locator('.revision-review p').textContent()).toBe(instruction)
  const request = page.waitForRequest('**/projects/*/jobs')
  await page.getByRole('button', { name:'重新拟定' }).click()
  expect((await request).postDataJSON()).toEqual({
    id:requestId,
    kind:'plan', instruction, proposalId:'a', baseId:null, revision:1,
  })
})

test('恢复原计划后未回答的问题重新必答', async ({ page }) => {
  await page.getByLabel('保留执行步骤2').uncheck()
  await page.getByLabel('保留第 1 题及答案').uncheck()
  await page.getByLabel('保留第 2 题及答案').uncheck()
  await expect(page.getByRole('button', { name:'确认构建' })).toBeEnabled()
  page.once('dialog', dialog => dialog.accept())
  await page.getByText('恢复原计划', { exact:true }).click()
  await expect(page.getByText('去回答第 1 题')).toBeVisible()
  await expect(page.getByRole('button', { name:'确认构建' })).toBeDisabled()
})

for (const entry of ['弹窗', '计划卡']) for (const kind of ['build', 'plan']) {
  test(entry + ' ' + kind + ' 保留手改和多段反馈，排除已移除的答案', async ({ page }) => {
    const prose = '手改清单\n请优先采纳我的反馈：正文中的原话'
    const feedback = '改为按名称\n\n保留分组'
    const body = prose + '\n排序：按时间\n请优先采纳我的反馈：' + feedback
    const instruction = '请基于以下范围、已答内容和修改意见重新拟定首版方案，优先满足修改意见。\n' + body
    const posts:unknown[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/jobs')) posts.push(request.postDataJSON())
    })
    await page.getByLabel('编辑计划').fill(prose)
    await page.getByLabel('自定义答案 1').fill('过时回答')
    await page.getByLabel('保留第 1 题及答案').uncheck()
    await page.getByLabel('自定义答案 2').fill('按时间')
    await page.getByLabel('继续描述需求').fill(feedback)
    await page.locator('.plan-add').click()
    await page.reload()
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    await expect(dialog.locator('legend')).toHaveText(['排序'])
    await expect(dialog.getByLabel('方案正文')).toHaveValue(prose)
    await expect(dialog.getByLabel('方案反馈')).toHaveValue(feedback)
    const preview = dialog.locator('details').filter({ hasText:'查看将要发送的内容' })
    await preview.locator('summary').click()
    expect(await preview.locator('p').textContent()).toBe(body)
    await dialog.getByRole('button', { name:'稍后' }).click()
    const review = page.locator(kind === 'build' ? '.plan-review' : '.revision-review')
    await review.locator('summary').click()
    expect(await review.locator('p').textContent()).toBe(kind === 'build' ? body : instruction)
    if (entry === '弹窗') await page.getByRole('button', { name:'查看初步方案' }).click()
    const name = entry === '弹窗' ? (kind === 'build' ? '批准并构建' : '按反馈重拟')
      : (kind === 'build' ? '确认构建' : '重新拟定')
    expect(posts).toEqual([])
    const response = page.waitForResponse('**/projects/*/jobs')
    await page.getByRole('button', { name, exact:true }).click()
    expect((await response).ok()).toBe(true)
    expect(posts).toEqual([{
      id:requestId, kind, proposalId:'a', baseId:null, revision:1,
      ...(kind === 'build' ? { instruction:'清单', plan:body } : { instruction }),
    }])
  })
}
