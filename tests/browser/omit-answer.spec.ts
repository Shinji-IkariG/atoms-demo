import { expect, test } from './session.ts'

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
  const final = await page.getByLabel('编辑计划').inputValue() + '\n排序：时间'
  await page.getByText(/核对提交内容/).click()
  expect(await page.locator('.plan-review p').textContent()).toBe(final)
  const request = page.waitForRequest('**/projects/*/jobs')
  await build.click()
  expect((await request).postDataJSON()).toMatchObject({ kind:'build', plan:final })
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
  const request = page.waitForRequest('**/projects/*/jobs')
  await page.getByRole('button', { name:'重新拟定' }).click()
  expect((await request).postDataJSON()).toMatchObject({ kind:'plan', instruction:'请按以下正文和已答内容重新拟定计划。\n仅添加\n排序：名称' })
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
