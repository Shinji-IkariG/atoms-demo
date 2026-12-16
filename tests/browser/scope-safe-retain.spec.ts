import { planText } from '../../shared/intent-view.ts'
import { expect, test } from './session.ts'

test('逐条改写保留数据与 AI 边界，清空或勾除才缩围', async ({ page }) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const project = { id, title:'答疑', prompt:'答疑', revision:1, activeId:null, createdAt:1, updatedAt:2 }
  const blueprint = {
    goal:'首版帮助新手答疑', steps:['填写问题','保存答案'], checks:['显示答案'],
    storage:'本地保留最近三条', limits:['禁止发送历史记录'],
    architecture:{ audience:'新手', modules:['问答','保存答案'], flow:'确认后发送',
      ai:{ purpose:'解答', input:'仅当前问题', output:'答案文本' }, recovery:'保留输入' },
    questions:[{ question:'风格', choices:['简洁','详细'] }],
  }
  const job = { id:'a', kind:'plan', status:'complete', instruction:'答疑', notes:'计划', baseId:null, createdAt:1, events:[], blueprint }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  const posts:string[] = []
  await page.route('**/projects/*/jobs', route => {
    posts.push(route.request().postDataJSON().plan)
    return route.fulfill({ json:job })
  })
  await page.goto('/projects/' + id)
  const later = page.getByRole('dialog', { name:'确认初步方案' }).getByRole('button', { name:'稍后' })
  await later.click()
  const editor = page.getByLabel('编辑计划')
  const check = page.getByLabel('验收步骤1', { exact:true })
  const step = page.getByLabel('执行步骤2', { exact:true })
  const warning = page.getByText(/请重新核对数据保存/)
  await step.fill('  ')
  await expect(editor).toHaveValue(/。\n1\. 填写问题\n验收 · 显示答案$/)
  await expect(warning).toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  await page.getByText('恢复原计划', { exact:true }).click()
  await expect(editor).toHaveValue(planText(blueprint))
  await page.getByRole('button', { name:'简洁', exact:true }).click()
  await page.getByLabel('继续描述需求').fill('改用详细风格')
  await page.getByRole('button', { name:'补充到计划' }).click()
  const checks = ['用通俗话显示答案']
  await check.fill(checks[0]!)
  await page.reload()
  await later.click()
  await expect(editor).toHaveValue(planText({ ...blueprint, checks }))
  await expect(warning).toHaveCount(0)
  await expect(page.getByText('数据保存 · 本地保留最近三条')).toBeVisible()
  await step.fill('手动保存答案')
  const body = planText({ ...blueprint, checks, steps:['填写问题','手动保存答案'] })
  await expect(editor).toHaveValue(body)
  await page.getByText(/核对提交内容/).click()
  const final = body + '\n风格：简洁\n请优先采纳我的反馈：改用详细风格'
  expect(await page.locator('.plan-review p').textContent()).toBe(final)
  expect(posts).toEqual([])
  await page.getByRole('button', { name:'确认构建' }).click()
  await expect.poll(() => posts).toEqual([final])
})
