import { serve } from '../../server/http.ts'
import type { AgentBrief, StartJob } from '../../shared/contracts.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

test('两次重拟后仅批准当前正文与答案，旧稿可回看', async ({ page }) => {
  const original = '文字清单，仅本地保存'
  const lead = '请基于以下范围、已答内容和修改意见重新拟定首版方案，优先满足修改意见。\n'
  const inputs: AgentBrief[] = []
  const posts: StartJob[] = []
  const pending = Promise.withResolvers<void>()
  const db = await isolated()
  const close = await serve(db.store, {
    ...fixture,
    async generate(input, signal, started) {
      inputs.push(input)
      if (input.kind === 'build') return fixture.generate(input, signal, started)
      await started()
      const round = inputs.length
      if (round === 3) await pending.promise
      return { title:'清单', notes:'方案' + round, blueprint:{
        goal:'清单第' + round + '版', storage:'本地', limits:['禁止上传'],
        steps:round === 1 ? ['保存','分享'] : round === 2 ? ['保存','归档'] : ['保存'],
        checks:['可回显'],
        questions:[{ question:'排序', choices:['时间','名称'] }, { question:'布局', choices:['列表','网格'] }],
      } }
    },
  }, '127.0.0.1', 0, false)
  try {
    page.on('request', req => {
      if (req.method() === 'POST' && req.url().endsWith('/jobs')) posts.push(req.postDataJSON())
    })
    const button = (name:string) => page.getByRole('button', { name, exact:true })
    const editor = page.getByLabel('编辑计划')
    const order = page.getByLabel('自定义答案 1')
    const layout = page.getByLabel('自定义答案 2')
    await page.goto('http://127.0.0.1:' + close.port)
    await compose(page).fill(original)
    await page.getByText('帮我理清需求').click()
    await page.getByLabel('生成计划').click()
    await button('时间').click()
    await order.fill('按字数')
    await button('网格').click()
    await page.getByLabel('保留执行步骤2').uncheck()
    const keepLayout = page.getByLabel('保留第 2 题及答案')
    await keepLayout.uncheck()
    await keepLayout.check()
    await expect(layout).toHaveValue('网格')
    await keepLayout.uncheck()
    const first = '仅以以下范围为准，未保留的要求已取消，改写项替代原要求。\n1. 保存\n验收 · 可回显\n仅本地保存，禁止上传'
    await editor.fill(await editor.inputValue() + '\n仅本地保存，禁止上传')
    await button('重新拟定').click()
    await expect(editor).toHaveValue(/清单第2版/)
    await expect(order).toHaveValue('')
    await expect(layout).toHaveValue('')
    await button('名称').click()
    await layout.fill('紧凑排列')
    await editor.fill((await editor.inputValue()).replace('2. 归档\n', ''))
    const second = '清单第2版\n1. 保存\n数据 · 本地\n范围 · 禁止上传\n验收 · 可回显\n支持 Enter 保存'
    await editor.fill(await editor.inputValue() + '\n支持 Enter 保存')
    await page.reload()
    await expect(editor).toHaveValue(second)
    await expect(order).toHaveValue('名称')
    await expect(layout).toHaveValue('紧凑排列')
    await button('重新拟定').click()
    await expect(page.locator('.work-progress')).toBeVisible()
    await page.reload()
    await expect(page.locator('.work-progress')).toBeVisible()
    await expect(button('确认构建')).toHaveCount(0)
    pending.resolve()
    await expect(editor).toHaveValue(/清单第3版/)
    await expect(order).toHaveValue('')
    await expect(layout).toHaveValue('')
    const old = page.locator('.old-plan')
    await expect(old).toHaveCount(2)
    for (const card of await old.all()) await card.locator('summary').click()
    await expect(old.first()).toContainText('分享')
    await expect(old.first()).toContainText('按字数')
    await expect(old.last()).toContainText('归档')
    await expect(old.last()).toContainText('紧凑排列')
    await button('时间').click()
    await button('列表').click()
    await page.getByLabel('执行步骤1', { exact:true }).fill('按 Enter 保存')
    const final = '清单第3版\n1. 按 Enter 保存\n数据 · 本地\n范围 · 禁止上传\n验收 · 可回显\n排序：时间\n布局：列表'
    await page.locator('.plan-review summary').click()
    await expect(page.locator('.plan-review p')).toHaveText(final)
    await button('确认构建').click()
    await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页')
    const one = lead + first + '\n排序：按字数'
    const two = lead + second + '\n排序：名称\n布局：紧凑排列'
    // The build links to its source instruction. Only plan contains the approved text.
    const expected = [
      { kind:'plan', instruction:original, plan:undefined },
      { kind:'plan', instruction:one, plan:undefined },
      { kind:'plan', instruction:two, plan:undefined },
      { kind:'build', instruction:two, plan:final },
    ]
    const content = ({ kind, instruction, plan }:StartJob | AgentBrief) => ({ kind, instruction, plan })
    expect(posts.map(content)).toEqual(expected)
    expect(inputs.map(content)).toEqual(expected)
    expect(inputs.map(input => input.original)).toEqual(expected.map(() => original))
    expect(posts.slice(1).map(post => post.proposalId)).toEqual(posts.slice(0,3).map(post => post.id))
  } finally {
    pending.resolve()
    await close()
    await db.drop(true)
  }
})
