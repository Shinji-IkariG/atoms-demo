import { randomUUID } from 'node:crypto'
import { createProduct } from '../../bridge/product.ts'
import { ReviewBudgetExceeded } from '../../bridge/review-budget.ts'
import { reviewCases } from '../fixtures/product-reviews.ts'
import { isolated } from '../support/db.ts'
import { expect, previewPainted, test } from './session.ts'

async function history() {
  const { candidate, brief } = reviewCases[2]!
  const instruction = '课程报名、余位计算与候补递补联动的管理工作台'
  const result = await createProduct({ ...brief, original:instruction, instruction, plan:instruction },
    async (_prompt, _schema, _effort, phase) => {
      if (phase === 'review') throw new ReviewBudgetExceeded('timeout')
      return JSON.stringify(candidate)
    }, new AbortController().signal)
  if (!('files' in result)) throw Error('缺少可预览版本')

  const db = await isolated()
  try {
    const owner = randomUUID(), id = randomUUID(), first = randomUUID(), second = randomUUID()
    await db.store.create(owner, { id, prompt:instruction })
    await db.store.submit(owner, id, { id:first, kind:'build', instruction, baseId:null })
    await db.store.finish(owner, id, first, { status:'complete', result })
    await db.store.submit(owner, id, { id:second, kind:'build', instruction:'调整标题', baseId:first })
    await db.store.finish(owner, id, second, { status:'complete', result:{
      ...candidate, notes:'已调整标题', files:{ ...candidate.files, html:candidate.files.html.replace(candidate.title,'课程登记') },
    } })
    return { workspace:await db.store.workspace(owner, id), detail:await db.store.version(owner, id, first) }
  } finally {
    await db.drop()
  }
}

test('独立复核超时的初稿可从历史找回，风险只出现在对应版本', async ({ page }) => {
  const { workspace, detail } = await history()
  await page.route('**/workspace', route => route.fulfill({ json:workspace }))
  await page.route('**/versions/' + detail.id, route => route.fulfill({ json:detail }))
  await page.route('**/versions/*/verification', route =>
    route.fulfill({ json:{ ...route.request().postDataJSON(), at:Date.now() } }))
  await page.goto('/projects/' + workspace.project.id)
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  const warning = '独立复核未完成'
  await button('版本历史').click()
  const dialog = page.getByRole('dialog', { name:'查看历史版本' })
  await dialog.getByRole('searchbox').fill(warning)
  await expect(dialog.locator('.history-entry')).toHaveCount(1)
  await button('与当前版对比').click()
  const compare = dialog.getByRole('region', { name:'版本对比' })
  await expect(compare.getByText('所选 v1').locator('..')).toContainText(warning)
  await expect(compare.getByText('当前 v2', { exact:true }).locator('..')).not.toContainText(warning)
  await dialog.getByText('版本 1', { exact:true }).click()
  const preview = page.frameLocator('iframe[title="应用预览"]')
  await expect(preview.locator('h1')).toHaveText(reviewCases[2]!.candidate.title)
  await previewPainted(page)
  await preview.locator('#first').check()
  await expect(preview.locator('#count')).toHaveText('已勾选 1')
  const trace = page.locator('.decision-trace')
  await button('目标').click()
  await trace.locator('summary').click()
  await expect(trace.getByText(/独立复核未完成.*人工验收清单/)).toBeVisible()
  await button('版本历史').click()
  await button('返回当前 v2').click()
  await button('目标').click()
  await expect(trace).toContainText('已调整标题')
  await expect(trace).not.toContainText(warning)
})
