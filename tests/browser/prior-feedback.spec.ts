import { serve } from '../../server/http.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

test('重拟时只沿用上次填写的反馈，保留本轮输入和选择', async ({ page }) => {
  const db = await isolated()
  const calls:string[] = []
  const stop = await serve(db.store, {
    ...fixture,
    async generateContent() { throw Error('Unexpected content request') },
    async generate(input, _signal, started) {
      calls.push(input.instruction)
      await started()
      return { title:'清单', notes:'保存清单', blueprint:{
        goal:'记录清单', steps:['保存名称'], storage:'本地', limits:[], checks:['显示名称'],
        questions:[{ question:'排列', choices:['按时间','按字数'] }],
      } }
    },
  }, '127.0.0.1', 0, false)
  try {
    await page.goto('http://127.0.0.1:' + stop.port)
    await compose(page).fill('记录清单')
    await page.getByRole('button', { name:'先看方案' }).click()
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    const button = (name:string) => dialog.getByRole('button', { name, exact:true })
    const extra = dialog.getByLabel('方案反馈')
    const manual = dialog.getByRole('checkbox')
    const reuse = button('沿用上轮反馈')
    const revise = button('按反馈重拟')
    await button('按时间').click()
    await expect(reuse).toHaveCount(0)
    await revise.click()
    await dialog.getByText('查看本轮修改意见').click()
    await expect(reuse).toHaveCount(0)
    const prior = '保留空格\n请优先采纳我的反馈：显示日期'
    await extra.fill(prior)
    await manual.check()
    await revise.click()
    await expect(extra).toHaveValue('')
    await dialog.getByText('查看本轮修改意见').click()
    await expect(manual).not.toBeChecked()
    await expect(button('按时间')).toHaveAttribute('aria-pressed','false')
    await extra.fill('新增分类')
    await reuse.click()
    await expect(extra).toBeFocused()
    await expect(extra).toHaveValue('新增分类\n' + prior)
    await expect(reuse).toBeDisabled()
    await expect(manual).not.toBeChecked()
    await button('稍后').click()
    const open = page.getByRole('button', { name:'查看初步方案', exact:true })
    await expect(open).toBeFocused()
    await open.click()
    await extra.fill('字'.repeat(MAX_PROMPT - 1))
    await reuse.click()
    await expect(dialog.getByRole('alert')).toContainText('超过')
    await expect(revise).toBeDisabled()
    expect(calls).toHaveLength(3)
    await extra.fill('新增分类')
    await button('按字数').click()
    await reuse.click()
    await revise.click()
    await expect(extra).toHaveValue('')
    expect(calls[3]).toMatch(/排列：按字数\n请优先采纳我的反馈：新增分类\n保留空格\n请优先采纳我的反馈：显示日期$/)
  } finally {
    await stop()
    await db.drop(true)
  }
})
