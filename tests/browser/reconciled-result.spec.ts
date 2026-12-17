import type { Page } from '@playwright/test'
import { compose, expect, test } from './session.ts'

async function propose(page: Page) {
  await page.goto('/')
  await compose(page).fill('保存文字')
  await page.getByRole('button', { name:'先看方案', exact:true }).click()
  const approve = page.getByRole('button', { name:'批准并构建' })
  await expect(approve).toBeVisible()
  return approve
}

async function loseResponse(page: Page, retry: boolean) {
  const ids: string[] = []
  await page.route('**/projects/*/jobs', async route => {
    const request = route.request()
    const { id } = request.postDataJSON()
    ids.push(id)
    const response = await route.fetch()
    expect(response.status()).toBe(ids.length === 1 ? 202 : 200)
    if (ids.length > 1) {
      expect((await response.json()).status).toBe('complete')
      return route.fulfill({ response })
    }
    await expect.poll(async () => {
      const job = await page.request.get(request.url() + '/' + id)
      return (await job.json()).status
    }).toBe('complete')
    if (retry) await page.route('**/workspace', r => r.abort(), { times:1 })
    await route.abort()
  })
  return ids
}

for (const path of ['lookup', 'retry', 'superseded']) {
  const retry = path === 'retry'
  const superseded = path === 'superseded'
  const mode = superseded ? '免重试补查遇到其他版本' : retry ? '同一请求重试' : '自动补查免重试'
  if (!superseded) test(mode + '后展示批准生成的首版', async ({ page }) => {
    const approve = await propose(page)
    const ids = await loseResponse(page, retry)
    await approve.click()
    if (retry) {
      await expect(page.getByText(/暂时连不上工作区/).first()).toBeVisible()
      await approve.click()
    }
    await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toBeVisible()
    expect(ids).toEqual(retry ? [ids[0], ids[0]] : [ids[0]])
  })

  test(mode + '后保留旧版输入', async ({ page, isMobile }) => {
    const approve = await propose(page)
    await approve.click()
    const frame = page.locator('iframe[title="应用预览"]')
    const input = frame.contentFrame().getByLabel('待保存')
    await input.fill('未保存内容')
    await expect(frame).toHaveAttribute('data-edited', 'true')
    const button = (name: string) => page.getByRole('button', { name, exact:true })
    if (isMobile) await button('对话').click()
    await page.getByLabel('继续描述需求').fill('更新标题')
    const ids = await loseResponse(page, retry)
    if (superseded) {
      await page.route('**/workspace', async route => {
        const response = await route.fetch()
        const ws = await response.json()
        const id = crypto.randomUUID()
        ws.active = { ...ws.active, id, number:3 }
        ws.project.activeId = id
        ws.versions.unshift(ws.active)
        await route.fulfill({ response, json:ws })
      }, { times:1 })
    }
    await button('发送').click()
    if (retry) {
      await expect(page.getByText(/暂时连不上工作区/).first()).toBeVisible()
      await button('发送').click()
    }
    await expect(page.getByText(superseded ? /回看 v1/ : /已保留旧版预览/).first()).toBeVisible()
    if (isMobile) await button('工作区').click()
    await expect(input).toHaveValue('未保存内容')
    expect(ids).toEqual(retry ? [ids[0], ids[0]] : [ids[0]])
  })
}
