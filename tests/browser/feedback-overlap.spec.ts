import { serve } from '../../server/http.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

test('沿用反馈只合并相邻整行，批准时提交合并结果', async ({ page }) => {
  const db = await isolated()
  const stop = await serve(db.store, {
    ...fixture,
    async generate(input, signal, started) {
      if (input.kind !== 'plan') return fixture.generate(input, signal, started)
      await started()
      return { title:'库存', notes:'记录库存', blueprint:{
        goal:'记录库存', steps:['登记'], storage:'本地', limits:[], checks:['显示库存'], questions:[],
      } }
    },
  }, '127.0.0.1', 0, false)
  try {
    await page.goto('http://127.0.0.1:' + stop.port)
    await compose(page).fill('记录库存')
    await page.getByRole('button', { name:'先看方案' }).click()
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    const extra = dialog.getByLabel('方案反馈')
    const reuse = dialog.getByRole('button', { name:'沿用上轮反馈' })
    const prior = '库存低于七件标红\n出库登记批号\n显示日期'
    await extra.fill(prior)
    await dialog.getByRole('button', { name:'按反馈重拟' }).click()
    await dialog.getByText('查看本轮修改意见').click()
    const merged = '调整表格\n' + prior
    for (const count of [1, 2]) {
      await extra.fill(merged.split('\n').slice(0, count + 1).join('\n'))
      await reuse.click()
      await expect(extra).toHaveValue(merged)
      await expect(extra).toBeFocused()
      await expect(reuse).toBeDisabled()
    }
    const request = page.waitForRequest('**/projects/*/jobs')
    await dialog.getByRole('button', { name:'批准并构建' }).click()
    const body = (await request).postDataJSON()
    expect(body.kind).toBe('build')
    expect(body.plan.split('请优先采纳我的反馈：')).toEqual([expect.any(String), merged])
    const preview = page.frameLocator('iframe[title="应用预览"]')
    await expect(preview.getByRole('heading', { name:'测试页' })).toBeVisible()
    await page.goto('about:blank')
  } finally {
    await stop()
    await db.drop(true)
  }
})
