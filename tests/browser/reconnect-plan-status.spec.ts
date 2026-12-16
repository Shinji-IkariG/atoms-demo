import type { Locator, Page } from '@playwright/test'
import type { StartJob, Workspace } from '../../shared/contracts.ts'
import { compose, expect, test } from './session.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact:true })

test('签收后响应和补查均断线，任务完成后双击重试，双页刷新仍保留同一方案和版本', async ({ page, context, isMobile }) => {
  await page.goto('/')
  const other = await context.newPage()
  const pages = [page, other]
  const attempts: StartJob[] = []
  let workspaceUrl = ''
  const workspace = async (): Promise<Workspace> => (await page.request.get(workspaceUrl)).json()
  await page.route('**/api/projects/*/jobs', async route => {
    attempts.push(route.request().postDataJSON())
    const response = await route.fetch()
    if (attempts.length % 2 === 0) {
      expect(await response.json()).toMatchObject({ id:attempts.at(-2)!.id, status:"complete" })
      return route.fulfill({ response })
    }
    expect(response.status()).toBe(202)
    workspaceUrl = route.request().url().replace(/jobs$/, 'workspace')
    await page.route(workspaceUrl, r => r.abort(), { times:1 })
    await route.abort()
  })

  async function retry(control: Locator, alert: Locator) {
    const index = attempts.length
    await control.click()
    await expect(alert).toContainText('重试')
    const first = attempts[index]!
    await expect.poll(async () => (await workspace()).jobs.find(j => j.id === first.id)?.status).toBe('complete')
    await expect(control).toBeEnabled()
    const replay = page.waitForResponse(r => r.url().endsWith('/jobs') && r.request().method() === 'POST')
    // Let the first tab save the automatic check before both tabs load the new version.
    const check = first.kind === "build" ? page.waitForResponse(`**/versions/${first.id}/verification`) : null
    await control.dblclick()
    expect((await replay).ok()).toBe(true)
    if (check) expect((await check).ok()).toBe(true)
    await expect(alert).toHaveCount(0)
    expect(attempts.slice(index)).toEqual([first, first])
    return first
  }

  async function reloadBoth() {
    await Promise.all(pages.map(p => p.reload()))
    for (const p of pages) await expect(p.locator('.work-error')).toHaveCount(0)
  }

  await compose(page).fill('制作便签')
  const plan = await retry(button(page, '先看方案'), page.getByRole('alert'))
  await page.waitForURL('**/projects/*')
  await other.goto(page.url())
  await reloadBoth()
  for (const p of pages) {
    await expect(button(p, '批准并构建')).toBeEnabled()
    await p.getByText('查看或修改方案全文').click()
    await expect(p.getByLabel('方案正文')).toHaveValue(/输入文字并保存/)
  }
  expect(await workspace()).toMatchObject({ jobs:[{ id:plan.id, kind:'plan' }], versions:[] })

  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  await dialog.getByLabel('方案正文').fill('保存文字并显示字数')
  const build = await retry(button(page, '批准并构建'), dialog.getByRole('alert'))
  expect(build.proposalId).toBe(plan.id)
  expect(build.plan).toContain('保存文字并显示字数')
  await reloadBoth()
  for (const p of pages) await expect(button(p, '版本历史')).toContainText('v1')

  if (isMobile) await button(page, '对话').click()
  await page.getByLabel('继续描述需求').fill('加上清空按钮')
  const edit = await retry(button(page, '发送'), page.locator('.work-error'))
  expect(edit.baseId).toBe(build.id)
  await reloadBoth()
  for (const p of pages) await expect(button(p, '版本历史')).toContainText('v2')
  const final = await workspace()
  expect(final.jobs.map(j => j.id)).toEqual([plan.id, build.id, edit.id])
  expect(final.versions.map(v => v.id).sort()).toEqual([build.id, edit.id].sort())
  expect(final.active?.id).toBe(edit.id)
})
