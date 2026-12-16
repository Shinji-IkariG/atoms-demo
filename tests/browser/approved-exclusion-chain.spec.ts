import type { AgentBrief } from '../../shared/contracts.ts'
import { planText } from '../../shared/intent-view.ts'
import { serve } from '../../server/http.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

test('重拟换题后删除导出和对应答案，离开项目再批准只传最新范围', async ({ page }) => {
  const initial = {
    goal:'整理读书笔记', steps:['输入笔记'], checks:['重开可见笔记'],
    storage:'本地保存', limits:['最多保留三十条笔记'],
    questions:[
      { question:'整理方式', choices:['自动分类','手工分组'] },
      { question:'排序方式', choices:['按标题','按日期'] },
    ],
  }
  const revised = {
    ...initial, steps:['输入笔记并手工分组','导出笔记'],
    checks:['重开后按日期显示','可下载文件'],
    questions:[
      { question:'导出格式', choices:['表格文件','纯文本'] },
      { question:'分组展示', choices:['折叠列表','平铺卡片'] },
    ],
  }
  const calls:AgentBrief[] = []
  const db = await isolated()
  const stop = await serve(db.store, {
    ...fixture,
    async generate(input, signal, started) {
      calls.push(input)
      if (input.kind === 'build') return fixture.generate(input, signal, started)
      await started()
      return { title:'笔记', notes:'笔记方案', blueprint:calls.length === 1 ? initial : revised }
    },
  }, '127.0.0.1', 0, false)
  try {
    const home = 'http://127.0.0.1:' + stop.port
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    const click = (name:string) => dialog.getByRole('button', { name, exact:true }).click()
    await page.goto(home)
    await compose(page).fill(initial.goal)
    await page.getByRole('button', { name:'先看方案', exact:true }).click()
    await click('自动分类')
    await click('自动分类')
    await click('按标题')
    await expect(dialog.getByRole('button', { name:'批准并构建' })).toBeDisabled()
    await click('手工分组')
    await click('按日期')
    await dialog.getByLabel('方案反馈').fill('重开时恢复分组')
    await click('按反馈重拟')
    const body = dialog.getByLabel('方案正文')
    await expect(body).toHaveValue(planText(revised))
    const instruction = [
      '请基于以下范围、已答内容和修改意见重新拟定首版方案，优先满足修改意见。',
      planText(initial), '整理方式：手工分组', '排序方式：按日期', '请优先采纳我的反馈：重开时恢复分组',
    ].join('\n')
    expect(calls[1]).toMatchObject({ kind:'plan', instruction })
    await click('表格文件')
    await click('折叠列表')
    const retained = (await body.inputValue()).replace('\n2. 导出笔记','').replace('\n验收 · 可下载文件','')
    await dialog.getByText('查看或修改方案全文').click()
    await body.fill(retained)
    await click('稍后')
    await page.getByLabel('保留第 1 题及答案').uncheck()
    const project = page.url()
    await page.goto(home)
    await page.goto(project)
    await expect(dialog.getByText(/本次已排除 1 组问答/)).toBeVisible()
    await expect(body).toHaveValue(retained)
    await click('平铺卡片')
    await click('批准并构建')
    await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页')
    expect(calls.map(call => call.kind)).toEqual(['plan','plan','build'])
    expect(calls[2]).toMatchObject({
      instruction, previousBlueprint:null,
      plan:'整理读书笔记\n1. 输入笔记并手工分组\n数据 · 本地保存\n范围 · 最多保留三十条笔记\n验收 · 重开后按日期显示\n分组展示：平铺卡片',
    })
    expect(JSON.stringify(calls[2])).not.toMatch(/自动分类|按标题|导出|下载|表格文件|折叠列表/)
  } finally {
    await stop()
    await db.drop(true)
  }
})
