import { serve } from '../../server/http.ts'
import type { AgentBrief } from '../../shared/contracts.ts'
import { planText } from '../../shared/intent-view.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

test('两轮重拟并逐项改写后，追改新版仍能从首版查到批准正文和重拟依据', async ({ page, context, isMobile }) => {
  test.setTimeout(30000)
  const drafts = ['自动保存', '定时保存', '手动保存'].map(step => ({
    goal:'记录短句', steps:[step], storage:'本地', limits:['仅限文字'], checks:['显示保存时间'],
    questions:[{ question:'排列', choices:['按时间','按字数'] }],
  }))
  const rounds = [
    { answer:'按时间', feedback:'改为定时保存' },
    { answer:'按字数', feedback:'改用手动保存' },
  ]
  const revisions = rounds.map(({ answer, feedback }, i) => [
    '请基于以下范围、已答内容和修改意见重新拟定首版方案，优先满足修改意见。',
    planText(drafts[i]!), '排列：' + answer, '请优先采纳我的反馈：' + feedback,
  ].join('\n'))
  const approved = [
    '记录短句', '1. 点击保存按钮', '数据 · 本地', '范围 · 仅限文字', '验收 · 回显短句',
    '排列：按时间', '请优先采纳我的反馈：保留空格',
  ].join('\n')
  const follow = '将标题改为新版'
  const calls:AgentBrief[] = []
  const db = await isolated()
  const stop = await serve(db.store, {
    ...fixture,
    async generate(input, signal, started) {
      calls.push(input)
      if (input.kind === 'build') return fixture.generate(input, signal, started)
      await started()
      return { title:'短句', notes:'保存方案', blueprint:drafts[calls.length - 1]! }
    },
  }, '127.0.0.1', 0, false)
  try {
    await page.goto('http://127.0.0.1:' + stop.port)
    await compose(page).fill('记录短句')
    const click = (name:string) => page.getByRole('button', { name, exact:true }).click()
    await click('先看方案')
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    const choose = (name:string) => dialog.getByRole('button', { name, exact:true }).click()
    for (const [i, draft] of drafts.entries()) {
      await expect(dialog.getByLabel('方案正文')).toHaveValue(planText(draft))
      const round = rounds[i]
      if (!round) break
      await choose(round.answer)
      await dialog.getByLabel('方案反馈').fill(round.feedback)
      await click('按反馈重拟')
    }
    await choose('按时间')
    await click('稍后')
    await page.getByLabel('执行步骤1', { exact:true }).fill('点击保存按钮')
    await page.getByLabel('验收步骤1', { exact:true }).fill('回显短句')
    await page.getByLabel('继续描述需求').fill('保留空格')
    await page.locator('.plan-add').click()
    await page.locator('.plan-review summary').click()
    await expect(page.locator('.plan-review p')).toHaveText(approved)
    const heading = page.frameLocator('iframe[title="应用预览"]').locator('h1')
    const first = page.waitForResponse('**/versions/*/verification')
    await click('确认构建')
    await expect(heading).toHaveText('测试页')
    await first
    if (isMobile) await click('对话')
    await page.getByLabel('继续描述需求').fill(follow)
    const second = page.waitForResponse('**/versions/*/verification')
    await click('发送')
    await expect(heading).toHaveText('新版')
    await second
    expect(calls.map(({ kind, instruction, plan }) => [kind, instruction, plan])).toEqual([
      ['plan','记录短句',undefined], ...revisions.map(text => ['plan',text,undefined]),
      ['build',revisions[1],approved], ['build',follow,undefined],
    ])
    expect(calls[4]!.current?.html).toContain('<h1>测试页</h1>')

    // A fresh tab cannot fall back to the editor's session drafts.
    const history = await context.newPage()
    await history.goto(page.url())
    if (isMobile) await history.getByRole('button', { name:'对话', exact:true }).click()
    const turns = history.locator('.turn')
    await expect(turns).toHaveCount(5)
    for (const [i, draft] of drafts.entries()) {
      const turn = turns.nth(i)
      await turn.locator('.old-plan summary').click()
      const original = turn.locator('.old-plan p').first()
      await expect(original).toBeVisible()
      await expect(original).toHaveText(planText(draft))
      if (i > 0) {
        await turn.getByText('重拟方案 · 完整请求').click()
        await expect(turn.locator('.request details p')).toHaveText(revisions[i - 1]!)
      }
    }
    const v1 = turns.filter({ hasText:'版本 1' })
    await v1.locator('.approval-trace summary').click()
    const trace = v1.locator('.approval-trace p')
    await expect(trace.first()).toBeVisible()
    expect(await trace.allTextContents()).toEqual([approved, revisions[1]])
    const v2 = turns.filter({ hasText:'版本 2' })
    await expect(v2.locator('.version-card')).toContainText('当前版本')
    await expect(v2.locator('.request p')).toHaveText(follow)
    await expect(v2.locator('.approval-trace')).toHaveCount(0)
  } finally {
    await stop()
    await db.drop(true)
  }
})
