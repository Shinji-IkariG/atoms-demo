import { expect, test } from './session.ts'

test('拟定完成时，组合输入的候选字留在原草稿', async ({ page }) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const project = { id, title:'清单', prompt:'清单', revision:3, activeId:null, createdAt:1, updatedAt:2 }
  const job = { id:'a', kind:'plan', status:'complete', instruction:'清单', notes:'添加列表', baseId:null, createdAt:1, events:[] }
  const blueprint = { goal:'整理清单', steps:['填写名称'], storage:'本地记录', limits:['不支持同步'],
    checks:['新增物品','删除物品'], questions:[{ question:'显示范围', choices:['全部','部分'] }] }
  let finished = false
  let finish!: () => void
  const ready = new Promise<void>(resolve => { finish = resolve })
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[finished ? { ...job, blueprint } : { ...job, status:'running', notes:'' }],
    active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  await page.route('**/events', async route => {
    await ready
    finished = true
    await route.fulfill({ contentType:'text/event-stream', body:'data: ' + JSON.stringify({ ...job, blueprint }) + '\n\n' })
  })
  await page.goto('/projects/' + id)
  await page.getByRole('button', { name:'先看对话' }).click()
  const field = page.getByLabel('继续描述需求')
  await field.fill('按排序')
  await field.press('Home')
  await field.press('ArrowRight')
  const client = await page.context().newCDPSession(page)
  await client.send('Input.imeSetComposition', { text:'ri', selectionStart:2, selectionEnd:2 })
  await expect(field).toHaveValue('按ri排序')
  finish()
  await expect(page.getByLabel('编辑计划')).toBeVisible()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('按ri排序')
  await expect(page.getByRole('button', { name:'去回答第 1 题' })).toBeVisible()
  await expect(page.getByRole('button', { name:'补充到计划' })).toBeDisabled()
  await expect(field).toBeFocused()
  expect(await field.evaluate((el:HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([3, 3])
  await client.send('Input.insertText', { text:'日期' })
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()
  await page.getByRole('button', { name:'带入草稿' }).click()
  await expect(field).toHaveValue('按日期排序')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('降序')
  await page.keyboard.press('Control+Enter')
  await expect(page.getByLabel('已合入的反馈')).toHaveValue('按日期排序\n降序')
  await expect(page.getByLabel('自定义答案 1')).toHaveValue('')
  await expect(page.getByRole('button', { name:'确认构建' })).toBeDisabled()
  await page.getByRole('button', { name:'放弃计划' }).click()
  await expect(field).toHaveValue('按日期排序')
})
