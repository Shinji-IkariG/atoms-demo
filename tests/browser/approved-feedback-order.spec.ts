import { expect, test } from './session.ts'

const label = '请优先采纳我的反馈：'
const lead = '请基于以下范围、已答内容和修改意见重新拟定首版方案，优先满足修改意见。\n'
const prose = '手改正文\n' + label + '这是正文原文'
const body = prose + '\n排序：高分在前\n' + label + '改为低分在前\n保留并列'
const jobs = '**/projects/*/jobs'

test.beforeEach(async ({ page }) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const project = { id, title:'排名', prompt:'排名', revision:1, activeId:null, createdAt:1, updatedAt:2 }
  const blueprint = { goal:'排名', steps:['添加'], checks:['可添加'], storage:'本地', limits:[],
    questions:[{ question:'排序', choices:['高分在前','按名称'] }, { question:'分组', choices:['班级','年级'] }] }
  const job = { id:'a', kind:'plan', status:'complete', instruction:'排名', notes:'计划', baseId:null, createdAt:1, events:[], blueprint }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  await page.route(jobs, route => route.fulfill({ json:{ ...job, ...route.request().postDataJSON() } }))
  await page.goto('/projects/' + id)
  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  await dialog.getByRole('button', { name:'高分在前' }).click()
  await dialog.getByRole('button', { name:'班级' }).click()
  await dialog.getByLabel('方案反馈').fill('改为低分在前')
  await dialog.getByRole('button', { name:'稍后' }).click()
  await page.getByLabel('编辑计划').fill(prose)
  await page.getByLabel('保留第 2 题及答案').uncheck()
})

for (const revise of [false,true]) for (const card of [false,true]) {
  test((card ? '多次合入后对话卡' : '弹窗直接') + (revise ? '重拟' : '批准') + '保留反馈优先级', async ({ page }) => {
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    if (card) {
      await page.locator('.plan-add').click()
      await page.getByLabel('已合入的反馈').fill('临时意见')
      await expect(page.locator('.plan-review p')).toContainText(label + '临时意见')
      await page.getByLabel('已合入的反馈').fill('改为低分在前')
      await page.getByLabel('继续描述需求').fill('保留并列')
      await page.locator('.plan-add').click()
      await page.reload()
      await expect(dialog.getByLabel('方案反馈')).toHaveValue('改为低分在前\n保留并列')
    } else {
      await page.getByRole('button', { name:'查看初步方案' }).click()
      await dialog.getByLabel('方案反馈').fill('改为低分在前\n保留并列')
    }
    expect(await dialog.locator('details p').last().textContent()).toBe(body)
    if (card) {
      await dialog.getByRole('button', { name:'稍后' }).click()
      const review = page.locator(revise ? '.revision-review' : '.plan-review')
      await review.locator('summary').click()
      expect(await review.locator('p').textContent()).toBe(revise ? lead + body : body)
      expect(await page.locator('.thread').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    const request = page.waitForRequest(jobs)
    const name = card ? (revise ? '重新拟定' : '确认构建') : (revise ? '按反馈重拟' : '批准并构建')
    await page.getByRole('button', { name, exact:true }).click()
    expect((await request).postDataJSON()).toMatchObject(revise
      ? { kind:'plan', instruction:lead + body } : { kind:'build', plan:body })
  })
}

test('反馈前缀计入上限，手改正文后仍可修改已合入意见', async ({ page }) => {
  const input = page.getByLabel('继续描述需求')
  const limit = 6000 - (prose + '\n排序：高分在前\n' + label).length
  await input.fill('字'.repeat(limit + 1))
  await expect(page.locator('.plan-add')).toBeDisabled()
  await input.fill('字'.repeat(limit))
  await page.locator('.plan-add').click()
  await expect(page.getByRole('button', { name:'确认构建' })).toBeEnabled()
  await expect(page.getByRole('button', { name:'重新拟定' })).toBeDisabled()
  await page.getByLabel('编辑计划').fill(prose + '！')
  await expect(page.getByRole('button', { name:'确认构建' })).toBeDisabled()
  await page.getByLabel('已合入的反馈').fill('改为低分在前')
  await expect(page.getByRole('button', { name:'确认构建' })).toBeEnabled()
})

test('重开弹窗修改已合入反馈后只提交新意见', async ({ page }) => {
  await page.locator('.plan-add').click()
  await page.getByRole('button', { name:'查看初步方案' }).click()
  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  await dialog.getByLabel('方案反馈').fill('按编号')
  await dialog.getByRole('button', { name:'稍后' }).click()
  const build = page.getByRole('button', { name:'确认构建' })
  await expect(build).toBeDisabled()
  await page.locator('.plan-add').click()
  const request = page.waitForRequest(jobs)
  await build.click()
  expect((await request).postDataJSON().plan).toBe(prose + '\n排序：高分在前\n' + label + '按编号')
})
