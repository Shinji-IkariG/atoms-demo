import { expect, test } from './session.ts'

for (const action of ['全选', '输入', '切换字段', '失焦']) {
  test('带入草稿后保留用户操作：' + action, async ({ page }) => {
    const id = '11111111-1111-4111-8111-111111111111'
    const project = { id, title:'清单', prompt:'清单', revision:3, activeId:null, createdAt:1, updatedAt:2 }
    const job = { id:'a', kind:'plan', status:'complete', instruction:'清单', notes:'添加列表', baseId:null, createdAt:1, events:[] }
    await page.addInitScript(key => sessionStorage.setItem(key, JSON.stringify('排序')), 'draft:message-' + id)
    await page.route('**/workspace', route => route.fulfill({ json:{
      project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
    } }))
    await page.goto('/projects/' + id)
    await page.getByRole('dialog', { name:'确认初步方案' }).getByRole('button', { name:'稍后' }).click()
    const extra = page.getByLabel('继续描述需求')
    const bring = page.getByRole('button', { name:'带入草稿' })
    await extra.fill('列表')
    await bring.click()
    await expect(extra).toHaveValue('列表\n\n排序')
    await expect(extra).toBeFocused()

    // Act after React commits the duplicate click, before the browser paints.
    const result = await bring.evaluate(async (button:HTMLElement, action) => {
      const field = document.querySelector<HTMLTextAreaElement>('[aria-label="继续描述需求"]')!
      const editor = document.querySelector<HTMLElement>('[aria-label="编辑计划"]')!
      button.focus()
      button.click()
      await Promise.resolve()
      field.focus()
      if (action === '全选') field.select()
      if (action === '输入') {
        field.setSelectionRange(0, 0)
        document.execCommand('insertText', false, '新')
      }
      if (action === '切换字段') editor.focus()
      if (action === '失焦') field.blur()
      await new Promise(requestAnimationFrame)
      return { focused:document.activeElement === field, editing:document.activeElement === editor,
        start:field.selectionStart, end:field.selectionEnd }
    }, action)
    if (action === '全选') {
      await page.keyboard.insertText('筛选')
      await page.keyboard.press('Control+Enter')
      await expect(page.getByLabel('已合入的反馈')).toHaveValue('筛选')
    } else if (action === '输入') {
      await expect(extra).toHaveValue('新列表\n\n排序')
      expect(result).toMatchObject({ focused:true, start:1, end:1 })
    } else expect(result).toMatchObject({ focused:false, editing:action === '切换字段' })
  })
}
