import { serve } from '../../server/http.ts'
import { ApiError } from '../../server/problem.ts'
import { planText } from '../../shared/intent-view.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

test('重拟后批准构建失败，回看原计划与最终选择并带回草稿不会重发', async ({ page, isMobile }) => {
  const initial = '编辑活动邀请并自动发送短信'
  const change = '取消外发，只在本地保存邀请'
  const blueprint = {
    goal:'整理邀请草稿', steps:['编辑邀请'], storage:'本地', checks:['重开可查看'], limits:['不外发'],
    questions:[{ question:'保存方式', choices:['自动保存', '手动保存'] }],
  }
  const refusal = '未能按已确认的方案交付，本次未生成版本。请重新拟定方案，核对执行范围。'
  const db = await isolated()
  const stop = await serve(db.store, {
    ...fixture,
    async generateContent() { throw Error('Planning must not send in-app content') },
    async generate(input, _signal, started) {
      await started()
      if (input.kind === 'build') throw new ApiError(422, 'INVALID_CODE', refusal)
      return input.instruction.includes(change)
        ? { title:'邀请', notes:'本地草稿', blueprint }
        : { title:'邀请', notes:initial }
    },
  }, '127.0.0.1', 0, false)
  try {
    const jobs: string[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/jobs')) jobs.push(request.postDataJSON().kind)
    })
    const button = (name:string) => page.getByRole('button', { name, exact:true })
    await page.goto('http://127.0.0.1:' + stop.port)
    await compose(page).fill(initial)
    await button('先看方案').click()
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    await dialog.getByLabel('方案反馈').fill(change)
    await expect(dialog.getByText('重拟和构建均使用个人 Codex 额度')).toBeVisible()
    await button('按反馈重拟').click()
    await expect(dialog.getByRole('button', { name:'自动保存' })).toBeVisible()
    await button('稍后').click()
    await expect(page.getByText(/重新拟定会使用模型额度.*新计划需确认后才构建/)).toBeVisible()
    await expect(button('确认构建')).toBeDisabled()
    await button('自动保存').click()
    await button('手动保存').click()
    await expect(button('手动保存')).toHaveAttribute('aria-pressed', 'true')
    await button('确认构建').click()
    const issue = page.locator('.job-issue')
    await expect(issue).toContainText(refusal)
    await expect(issue).toContainText('重新发送会沿用已批准的方案')
    await expect(button('重新发送')).toBeEnabled()
    const input = page.getByLabel('继续描述需求')
    const draft = '再增加字数提示'
    await input.fill(draft)
    await page.reload()
    if (isMobile) await button('对话').click()
    await expect(input).toHaveValue(draft)
    const trace = page.locator('.approval-trace')
    await trace.getByText('按计划构建').click()
    const approved = planText(blueprint) + '\n保存方式：手动保存'
    await expect(trace.locator('p').first()).toHaveText(approved)
    await expect(trace.locator('p').last()).toContainText(change)
    const history = page.locator('.old-plan')
    await history.first().locator('summary').click()
    await expect(history.first()).toContainText(change)
    await expect(history.first().locator('p').first()).toHaveText(initial)
    await history.last().locator('summary').click()
    await expect(history.last().locator('p').last()).toHaveText(approved)
    await history.last().getByRole('button', { name:'带回输入框' }).click()
    await expect(input).toHaveValue(draft + '\n\n' + approved)
    await expect(issue).toContainText(refusal)
    expect(jobs).toEqual(['plan', 'plan', 'build'])
  } finally {
    await stop()
    await db.drop(true)
  }
})
