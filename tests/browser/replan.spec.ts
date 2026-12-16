import { expect, test } from './session.ts'

test('重新拟定仅发送当前范围和已答内容，保留旧计划与独立草稿', async ({ page }) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const project = { id, title:'清单', prompt:'清单', revision:3, activeId:null, createdAt:1, updatedAt:2 }
  const blueprint = { goal:'旧目标', steps:['添加','旧步骤'], checks:['可添加','旧验收'], storage:'旧数据', limits:['旧限制'],
    architecture:{ audience:'用户', modules:['旧模块'], flow:'旧流程', recovery:'旧恢复', ai:null },
    questions:[{ question:'排序', choices:['时间','名称'] }, { question:'未答', choices:['甲','乙'] }] }
  const job = { id:'a', kind:'plan', status:'complete', instruction:'旧原稿', notes:'计划', baseId:null,
    selection:'#list', createdAt:1, events:[], blueprint }
  const jobs = [job]
  const requests: unknown[] = []
  await page.addInitScript(key => sessionStorage.setItem(key, JSON.stringify('独立草稿')), 'draft:message-' + id)
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs, active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  await page.route('**/projects/*/jobs', route => {
    const body = route.request().postDataJSON()
    requests.push(body)
    const next = { ...job, ...body, blueprint:null, notes:'新计划' }
    jobs.push(next)
    return route.fulfill({ json:next })
  })
  await page.goto('/projects/' + id)
  await page.getByRole('dialog', { name:'确认初步方案' }).getByRole('button', { name:'稍后' }).click()
  await page.getByLabel('保留执行步骤2').uncheck()
  await page.getByLabel('保留验收步骤2').uncheck()
  await page.getByLabel('执行步骤1', { exact:true }).fill('快速添加')
  await page.getByLabel('自定义答案 1').fill('时间')
  const input = page.getByLabel('继续描述需求')
  await input.fill('支持键盘')
  const replan = page.getByRole('button', { name:'重新拟定' })
  await expect(replan).toBeDisabled()
  await page.locator('.plan-add').click()
  const editor = page.getByLabel('编辑计划')
  const current = await editor.inputValue()
  expect(current).toContain('快速添加')
  expect(current).toContain('支持键盘')
  expect(requests).toHaveLength(0)
  await replan.click()
  await expect(editor).toHaveValue('新计划')
  await page.getByText('查看计划', { exact:true }).click()
  await expect(page.locator('.old-plan')).toContainText('旧模块')
  await expect(page.locator('.old-plan')).toContainText('快速添加')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ kind:'plan', baseId:null, revision:3, selection:'#list',
    instruction:expect.stringContaining(current + '\n排序：时间') })
  expect(JSON.stringify(requests)).not.toMatch(/旧|未答|独立草稿/)
  await page.getByRole('button', { name:'放弃计划' }).click()
  await expect(input).toHaveValue('独立草稿')
})
