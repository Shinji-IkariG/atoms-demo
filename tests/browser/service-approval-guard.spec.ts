import { serve } from '../../server/http.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

test('应用内 AI 不可用时两处均禁止批准依赖它的旧方案，重拟后可批准', async ({ page }) => {
  const db = await isolated()
  const calls: string[] = []
  const stop = await serve(db.store, {
    ...fixture, mode:'service',
    async generate(input, _signal, started) {
      const manual = input.kind === 'build' || input.instruction.includes('改为手动输入')
      const blueprint = {
        goal:manual ? '手动填写摘要' : '自动摘要', steps:['填写笔记'], storage:'本地', checks:['查看摘要'], limits:[], questions:[],
        architecture:{ audience:'读者', modules:['笔记'], flow:'填写并保存', recovery:'保留草稿',
          ai:manual ? null : { purpose:'整理', input:'笔记', output:'摘要' } },
      }
      if (input.kind === 'build') return { ...await fixture.generate(input, _signal, started), blueprint }
      await started()
      calls.push(input.instruction)
      return { title:'笔记', notes:'整理笔记', blueprint }
    },
  }, '127.0.0.1', 0, false)
  try {
    const errors:string[] = []
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    page.on('pageerror', err => errors.push(err.message))
    await page.goto('http://127.0.0.1:' + stop.port)
    const button = (name:string) => page.getByRole('button', { name, exact:true })
    await compose(page).fill('整理笔记')
    await button('先看方案').click()
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    const approve = button('批准并构建')
    await expect(approve).toBeDisabled()
    const feedback = dialog.getByLabel('方案反馈')
    await feedback.fill('保留标题')
    const suggest = button('填入手动输入建议')
    await suggest.click()
    await expect(suggest).toBeDisabled()
    await expect(feedback).toHaveValue('保留标题\n关闭应用内 AI，改为手动输入')
    await expect(approve).toBeDisabled()
    await button('稍后').click()
    await button('补充到计划').click()
    await expect(button('重新拟定')).toBeEnabled()
    await expect(button('确认构建')).toBeDisabled()
    await button('查看初步方案').click()
    expect(calls).toHaveLength(1)
    await button('按反馈重拟').click()
    await expect(dialog).toContainText('手动填写摘要')
    expect(calls[1]).toContain('保留标题\n关闭应用内 AI，改为手动输入')
    await expect(approve).toBeEnabled()
    await approve.click()
    await expect(page.frameLocator('iframe[title=应用预览]').getByLabel('待保存')).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await page.close()
    await stop()
    await db.drop(true)
  }
})
