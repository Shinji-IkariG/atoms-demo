import { serve } from '../../server/http.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

test('本轮反馈仅部分匹配上轮时仍可沿用，刷新后批准保留两条完整意见', async ({ page }) => {
  const errors:string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  const db = await isolated()
  const stop = await serve(db.store, {
    ...fixture,
    async generate(input, signal, started) {
      if (input.kind === 'build') return fixture.generate(input, signal, started)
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
    const reuse = button('沿用上轮反馈')
    const approve = button('批准并构建')
    await button('按时间').click()
    await extra.fill('显示日期')
    await button('按反馈重拟').click()
    await dialog.getByText('查看本轮修改意见').click()
    await expect(approve).toBeDisabled()
    await extra.fill('显示日期筛选器')
    await button('按字数').click()
    await expect(reuse).toBeEnabled()
    await reuse.click()
    await expect(reuse).toBeDisabled()
    const combined = '显示日期筛选器\n显示日期'
    await button('稍后').click()
    await page.getByRole('button', { name:'查看初步方案', exact:true }).click()
    await expect(extra).toHaveValue(combined)
    await page.reload()
    await expect(extra).toHaveValue(combined)
    await expect(button('按字数')).toHaveAttribute('aria-pressed', 'true')
    const request = page.waitForRequest('**/projects/*/jobs')
    await approve.click()
    const body = (await request).postDataJSON()
    expect(body.kind).toBe('build')
    expect(body.plan).toMatch(/排列：按字数\n请优先采纳我的反馈：显示日期筛选器\n显示日期$/)
    expect(body.plan).not.toContain('按时间')
    await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页')
    expect(errors).toEqual([])
  } finally {
    await stop()
    await db.drop(true)
  }
})
