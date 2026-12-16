import type { Page } from '@playwright/test'
import type { Workspace } from '../../shared/contracts.ts'
import { compose, expect, test } from './session.ts'

async function review(page: Page) {
  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  const open = page.getByRole('button', { name:'查看初步方案' })
  await expect(dialog.or(open).first()).toBeVisible()
  if (!await dialog.isVisible()) await open.click()
  await expect(dialog).toContainText('目标')
  return dialog
}

test('两页批准冲突时拒绝旧方案，仅新版方案可构建 v1', async ({ page, context }) => {
  await page.goto('/')
  await compose(page).fill('做一个能保存文字并在重新打开时显示的便签')
  await page.getByRole('button', { name:'先看方案', exact:true }).click()
  const first = await review(page)
  const api = '/api' + new URL(page.url()).pathname
  const workspace = async (): Promise<Workspace> => (await page.request.get(api + '/workspace')).json()
  const submission = (tab: Page) => tab.waitForResponse(response =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === api + '/jobs')

  const initial = await workspace()
  expect(initial.jobs).toMatchObject([{ kind:'plan', status:'complete' }])
  const originalId = initial.jobs[0]!.id
  const other = await context.newPage()
  await other.goto(page.url())
  const stale = await review(other)

  const feedback = '保存后请显示成功提示'
  await first.getByRole('textbox', { name:'方案反馈' }).fill(feedback)
  const replanning = submission(page)
  await first.getByRole('button', { name:'按反馈重拟' }).click()
  const replan = await replanning
  expect(replan.ok()).toBeTruthy()
  expect(replan.request().postDataJSON()).toMatchObject({
    kind:'plan', proposalId:originalId, instruction:expect.stringContaining(feedback),
  })
  const revisedId = (await replan.json()).id
  expect(revisedId).not.toBe(originalId)
  const plans = [
    { id:originalId, kind:'plan', status:'complete' },
    { id:revisedId, kind:'plan', status:'complete' },
  ]
  await expect.poll(async () => (await workspace()).jobs).toMatchObject(plans)
  const revised = await review(page)

  const approvingOld = submission(other)
  await stale.getByRole('button', { name:'批准并构建' }).click()
  const conflict = await approvingOld
  expect(conflict.request().postDataJSON()).toMatchObject({ kind:'build', proposalId:originalId })
  expect(conflict.status()).toBe(409)
  const { message } = await conflict.json()
  expect(message).toContain('方案')
  await expect(other.getByRole('alert').filter({ hasText:message }).first()).toBeVisible()
  expect(await workspace()).toMatchObject({ jobs:plans, versions:[], active:null })

  const approvingNew = submission(page)
  await revised.getByRole('button', { name:'批准并构建' }).click()
  const build = await approvingNew
  expect(build.ok()).toBeTruthy()
  expect(build.request().postDataJSON()).toMatchObject({ kind:'build', proposalId:revisedId })
  await expect(page.getByRole('button', { name:'版本历史' })).toContainText('v1')
  const { id } = await build.json()
  expect(await workspace()).toMatchObject({
    jobs:[...plans, { id, kind:'build', status:'complete' }], versions:[{ id }], active:{ id },
  })
})
