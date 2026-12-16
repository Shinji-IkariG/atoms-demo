import { randomUUID } from 'node:crypto'
import { flagReview } from '../../bridge/review-hint.ts'
import { reviewCases } from '../fixtures/product-reviews.ts'
import { isolated } from '../support/db.ts'
import { expect, test } from './session.ts'

test('复核回退、停止和失败只记录阶段开始，勾选仅用于生成结果', async ({ page, isMobile }) => {
  const db = await isolated()
  try {
    const owner = randomUUID(), id = randomUUID(), first = randomUUID()
    const instruction = '课程报名管理'
    await db.store.create(owner, { id, prompt:instruction })
    for (const status of ['complete', 'stopped', 'failed'] as const) {
      const job = status === 'complete' ? first : randomUUID()
      await db.store.submit(owner, id, { id:job, kind:'build', instruction, baseId:job === first ? null : first })
      await db.store.progress(job, 'generating', 'compose')
      await db.store.progress(job, 'generating', 'review')
      if (status === 'complete') {
        await db.store.progress(job, 'checking')
        const result = flagReview(reviewCases[2]!.candidate, '独立复核未完成。')
        await db.store.finish(owner, id, job, { status, result })
      } else {
        await db.store.finish(owner, id, job, { status, message:'任务中断' })
      }
    }
    const workspace = await db.store.workspace(owner, id)
    await page.route('**/workspace', route => route.fulfill({ json:workspace }))
    await page.route('**/versions/*/verification', route =>
      route.fulfill({ json:{ ...route.request().postDataJSON(), at:Date.now() } }))
    await page.goto('/projects/' + id)
    if (isMobile) await page.getByRole('button', { name:'对话', exact:true }).click()
    await expect(page.locator('.delivery')).toContainText('独立复核未完成')
    for (const [index, label] of ['版本已生成', '已停止', '生成未完成'].entries()) {
      const steps = page.locator('.steps').nth(index)
      await steps.locator('summary').click()
      await expect(steps.getByText('开始核对功能与方案')).toBeVisible()
      await expect(steps.locator('div').last()).toContainText(label)
      await expect(steps.locator('.lucide-check')).toHaveCount(index === 0 ? 1 : 0)
      expect(await steps.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    await expect(page.locator('.steps .complete .lucide-check')).toBeVisible()
  } finally {
    await db.drop()
  }
})
