import { incompleteDesign } from '../../shared/review-notice.ts'
import { expect, test } from './session.ts'

test('逐条取舍后自由编辑，核对并提交当前正文', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:640 })
  const id = '11111111-1111-4111-8111-111111111111'
  const project = { id, title:'清单', prompt:'清单', revision:1, activeId:null, createdAt:1, updatedAt:2 }
  const blueprint = { goal:'可删除清单', steps:['添加','删除'], checks:['可添加','可删除'], storage:'本地', limits:[],
    architecture:{ audience:'用户', modules:['删除'], flow:'自动删除', recovery:'重试删除', ai:null },
    questions:[{ question:'排序', choices:['时间','名称'] }] }
  const job = { id:'a', kind:'plan', status:'complete', instruction:'清单', notes:incompleteDesign + ' 计划', baseId:null, createdAt:1, events:[], blueprint }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  await page.route('**/projects/*/jobs', route => route.fulfill({ json:{ ...job, ...route.request().postDataJSON() } }))
  await page.goto('/projects/' + id)
  const modal = page.getByRole('dialog', { name:'确认初步方案' })
  await expect(modal.getByText(incompleteDesign)).toBeVisible()
  await expect(modal.getByLabel('方案正文')).not.toHaveValue(/时间不足/)
  await page.getByRole('dialog', { name:'确认初步方案' }).getByRole('button', { name:'稍后' }).click()
  await expect(page.locator('.plan-card').getByText(incompleteDesign)).toBeVisible()
  await page.getByText('去回答第 1 题').click()
  await expect(page.getByRole('group', { name:/排序/ })).toBeFocused()
  await page.getByRole('button', { name:'时间', exact:true }).click()
  await page.getByLabel('保留执行步骤2').uncheck()
  await page.getByLabel('保留验收步骤2').uncheck()
  await page.getByLabel('执行步骤1', { exact:true }).fill('快速添加')
  await page.getByLabel('验收步骤1', { exact:true }).fill('回车添加')
  await page.reload()
  await page.getByRole('dialog', { name:'确认初步方案' }).getByRole('button', { name:'稍后' }).click()
  const editor = page.getByLabel('编辑计划')
  await expect(editor).toHaveValue('仅以以下范围为准，未保留的要求已取消，改写项替代原要求。\n1. 快速添加\n验收 · 回车添加')
  await page.getByText('大屏编辑', { exact:true }).click()
  await page.getByLabel('大屏正文').fill('手写计划')
  await page.getByText('完成编辑').click()
  await expect(page.getByLabel('保留执行步骤2')).toHaveCount(0)
  page.once('dialog', dialog => dialog.dismiss())
  await page.getByText('恢复原计划').click()
  await expect(editor).toHaveValue('手写计划')
  await page.getByText(/核对提交内容/).click()
  const final = '手写计划\n排序：时间'
  expect(await page.locator('.plan-review p').textContent()).toBe(final)
  const request = page.waitForRequest('**/projects/*/jobs')
  await page.getByRole('button', { name:'确认构建' }).click()
  expect((await request).postDataJSON().plan).toBe(final)
})
