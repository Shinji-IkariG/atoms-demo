import { expect, test } from './session.ts'

test('复制到反馈后稍后带入，只保留一次草稿和原有手写内容', async ({ page }) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const project = { id, title:'清单', prompt:'清单', revision:3, activeId:null, createdAt:1, updatedAt:2 }
  const job = { id:'a', kind:'plan', status:'complete', instruction:'清单', notes:'添加列表', baseId:null, createdAt:1, events:[] }
  const draft = '排序\n  按日期'
  await page.addInitScript(({ key, draft }) => sessionStorage.setItem(key, JSON.stringify(draft)),
    { key:'draft:message-' + id, draft })
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  await page.goto('/projects/' + id)
  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  const manual = '  分组\n\n分组'
  await dialog.getByLabel('方案反馈').fill(manual)
  await dialog.getByText('对话里还有草稿，未包含在本次反馈中').click()
  await dialog.getByRole('button', { name:'复制到反馈' }).click()
  await dialog.getByRole('button', { name:'稍后' }).click()
  const extra = page.getByLabel('继续描述需求')
  const bring = page.getByRole('button', { name:'带入草稿' })
  const copied = manual + '\n' + draft
  await expect(extra).toHaveValue(copied)
  await bring.click()
  await expect(extra).toHaveValue(copied)

  const repeated = copied + '\n' + draft + '\n备注  '
  await extra.fill(repeated)
  await bring.click()
  await expect(extra).toHaveValue(repeated)

  const partial = '先' + draft + '调整'
  await extra.fill(partial)
  await bring.click()
  await expect(extra).toHaveValue(partial + '\n\n' + draft)
})
