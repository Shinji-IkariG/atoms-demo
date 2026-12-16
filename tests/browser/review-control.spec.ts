import type { Page } from '@playwright/test'
import { expect, test } from './session.ts'

async function openReview(page:Page, mobile:boolean) {
  const id = 'ab381a01-4582-4ceb-ab33-b20fc0888157'
  const project = { id, title:'清单', prompt:'整理清单', revision:3, activeId:null, createdAt:1, updatedAt:2 }
  const blueprint = {
    goal:'整理清单', steps:['添加条目','删除条目'], checks:['可添加','可删除'], storage:'本地', limits:[],
    architecture:{ audience:'个人', modules:['清单'], flow:'输入并保存', recovery:'重试', ai:null },
    questions:[
      { question:'排序依据', choices:['名称','时间'] },
      { question:'删除方式', choices:['永久删除','移入回收站'] },
    ],
  }
  const job = { id:'df313860-9843-4091-be0b-c3ba7db7cc47', projectId:id, kind:'plan', status:'complete',
    instruction:project.prompt, notes:'整理清单', baseId:null, createdAt:2, events:[], blueprint }
  const jobs = [job]
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs, active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  await page.route('**/projects/*/jobs', route => {
    const next = { ...job, ...route.request().postDataJSON(), notes:'已重新拟定' }
    jobs.push(next)
    return route.fulfill({ json:next })
  })
  await page.goto('/projects/' + id)
  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  const open = page.getByRole('button', { name:'查看初步方案' })
  const reopen = async () => {
    if (mobile) await open.tap()
    else await open.press('Enter')
    await expect(dialog).toBeVisible()
  }
  await expect(open.or(dialog).first()).toBeVisible()
  if (!await dialog.isVisible()) await reopen()
  return { dialog, reopen, approve:dialog.getByRole('button', { name:'批准并构建' }),
    later:dialog.getByRole('button', { name:'稍后' }) }
}

test('仅答第二题后重开仍需第一题，重拟只发送已答内容和反馈', async ({ page, isMobile }) => {
  const { dialog, reopen, approve, later } = await openReview(page, !!isMobile)
  const answer = '确认后删除'
  const feedback = '增加撤销操作'
  const second = dialog.getByRole('textbox', { name:'自定义回答 2' })
  await expect(approve).toBeDisabled()
  await second.fill(answer)
  await later.click()
  await expect(dialog).toBeHidden()
  await reopen()
  await expect(second).toHaveValue(answer)
  for (const name of ['名称','时间']) {
    await expect(dialog.getByRole('button', { name, exact:true })).toHaveAttribute('aria-pressed', 'false')
  }
  await dialog.getByRole('textbox', { name:'方案反馈' }).fill(feedback)
  await expect(approve).toBeDisabled()
  const request = page.waitForRequest('**/projects/*/jobs')
  await dialog.getByRole('button', { name:'按反馈重拟' }).click()
  const body = (await request).postDataJSON()
  expect(body).toMatchObject({ kind:'plan', instruction:expect.stringContaining('删除方式：' + answer) })
  expect(body.instruction).toContain(feedback)
  expect(JSON.stringify(body)).not.toMatch(/排序依据|名称|时间/)
})

test('已答完问题但取消全部执行和验收步骤后无法批准', async ({ page, isMobile }) => {
  const { dialog, reopen, approve, later } = await openReview(page, !!isMobile)
  await dialog.getByRole('button', { name:'时间', exact:true }).click()
  await expect(approve).toBeDisabled()
  await dialog.getByRole('button', { name:'移入回收站', exact:true }).click()
  await expect(approve).toBeEnabled()
  await later.click()
  await expect(dialog).toBeHidden()
  for (const label of ['保留执行步骤1','保留执行步骤2','保留验收步骤1','保留验收步骤2']) {
    await page.getByLabel(label, { exact:true }).uncheck()
  }
  await reopen()
  await expect(approve).toBeDisabled()
})
