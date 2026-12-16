import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import type { Workspace } from '../../shared/contracts.ts'
import { compose, expect, test } from './session.ts'

async function failedApproval(page: Page) {
  await page.goto('/')
  await compose(page).fill('错误测试')
  await page.getByRole('button', { name:'先看方案', exact:true }).click()
  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  await dialog.getByRole('button', { name:'批准并构建' }).click()
  const retry = page.getByRole('button', { name:'重新发送', exact:true })
  await expect(retry).toBeVisible()

  const api = '/api' + new URL(page.url()).pathname
  const workspace = async (): Promise<Workspace> => (await page.request.get(api + '/workspace')).json()
  const { jobs } = await workspace()
  expect(jobs).toMatchObject([
    { kind:'plan', status:'complete' },
    { kind:'build', status:'failed', instruction:'错误测试', plan:expect.any(String) },
  ])
  const failed = jobs[1]!
  const resend = async () => {
    const submission = page.waitForResponse(response =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === api + '/jobs')
    await retry.click()
    const response = await submission
    expect(response.request().postDataJSON()).toMatchObject({
      kind:'build', retryOf:failed.id, instruction:failed.instruction, plan:failed.plan, baseId:null,
    })
    return response
  }
  return { api, jobs, workspace, resend }
}

test('另一页完成新方案后，旧页重新发送冲突且不启动构建', async ({ page, context }) => {
  const { api, jobs, workspace, resend } = await failedApproval(page)
  const other = await context.newPage()
  const id = randomUUID()
  const plan = await other.request.post(api + '/jobs', { data:{
    id, kind:'plan', instruction:'做一个能保存文字的便签', baseId:null,
  } })
  expect(plan.status()).toBe(202)
  const expected = {
    jobs:[...jobs, { id, kind:'plan', status:'complete' }],
    project:{ activeId:null }, active:null, versions:[],
  }
  await expect.poll(workspace).toMatchObject(expected)

  expect((await resend()).status()).toBe(409)
  expect(await workspace()).toMatchObject(expected)
})

test('已批准的构建失败后仍是最新任务时可重新发送', async ({ page }) => {
  const { jobs, workspace, resend } = await failedApproval(page)
  const response = await resend()
  expect(response.status()).toBe(202)
  const { id } = await response.json()
  expect(id).not.toBe(jobs[1]!.id)
  await expect.poll(workspace).toMatchObject({
    jobs:[...jobs, { id, kind:'build', status:'failed', plan:jobs[1]!.plan }],
    project:{ activeId:null }, active:null, versions:[],
  })
})
