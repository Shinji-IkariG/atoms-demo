import { randomUUID } from 'node:crypto'
import { expect, test } from './session.ts'

for (const [status, dismiss, reopen] of [
  ['running', '先看对话', '查看拟定进度'],
  ['complete', '稍后', '查看初步方案'],
]) {
  test('自动弹出后点击「' + dismiss + '」可直接用键盘重新打开方案', async ({ page }) => {
    const id = randomUUID()
    const project = { id, title:'阅读清单', prompt:'整理书目', revision:1, activeId:null, createdAt:1, updatedAt:2 }
    const job = { id:randomUUID(), projectId:id, kind:'plan', status, instruction:project.prompt,
      notes:'按书名整理', baseId:null, blueprint:null, createdAt:Date.now(), events:[] }
    await page.route('**/workspace', route => route.fulfill({ json:{
      project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
    } }))
    await page.route('**/projects/*/jobs/*', route => route.fulfill({ json:job }))
    await page.route('**/events', () => {})
    await page.goto('/projects/' + id)
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    const trigger = page.getByRole('button', { name:reopen })
    await dialog.getByRole('button', { name:dismiss }).click()
    await expect(trigger).toBeInViewport({ ratio:1 })
    await expect(trigger).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
  })
}
