import { serve } from '../../server/http.ts'
import type { AgentBrief } from '../../shared/contracts.ts'
import { blueprint, planText } from '../../shared/intent.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

const longChoice = 'OfflineArchive'.repeat(6)
const modules = ['目录','检索','标签','收藏','归档','恢复','导出']
function proposal(round:number) {
  return blueprint.parse({
    goal:'整理本地图书目录第' + round + '版，支持离线查阅和批量恢复。' + longChoice,
    architecture:{
      audience:'读书小组', modules:modules.map(m => m + '模块负责记录变更并检查离线索引' + longChoice),
      flow:'选择条目后更新目录，再同步本地检索索引。', ai:null,
      recovery:'写入失败时回滚索引，保留尚未提交的目录修改。',
    },
    steps:modules.map(m => '打开' + m + '，核对每条记录的来源、更新时间和当前状态后确认操作。'),
    checks:modules.slice(1).map(m => m + '完成后刷新页面，确认筛选条件与记录顺序一致。'),
    storage:'仅保存在本地浏览器中。',
    limits:['清除缓存可能导致数据丢失，请先导出备份。','不支持跨设备同步。','不自动合并重复条目。','离线索引标识' + longChoice],
    questions:[{ question:'索引格式', choices:[longChoice,'简短'] }, { question:'排序方式', choices:['按名称','按时间'] }],
  })
}

for (const [width,height] of [[320,568],[375,667],[412,915],[1470,835]] as const) {
  test.describe(width + 'px 长方案', () => {
    test.use({ viewport:{ width,height } })
    test('核对范围、键盘回答、编辑重拟并批准全文', async ({ page }, info) => {
      test.skip(info.project.name !== (width < 600 ? 'mobile' : 'desktop'))
      const inputs:AgentBrief[] = []
      const db = await isolated()
      const close = await serve(db.store, {
        ...fixture,
        async generate(input, signal, started) {
          inputs.push(input)
          if (input.kind === 'build') return fixture.generate(input, signal, started)
          await started()
          return { title:'图书目录', notes:'目录方案', blueprint:proposal(inputs.length) }
        },
      }, '127.0.0.1', 0, false)
      try {
        await page.goto('http://127.0.0.1:' + close.port)
        await compose(page).fill('设计离线图书目录，提供检索、标签、收藏、归档和恢复。')
        await page.getByText('帮我理清需求').click()
        await page.getByLabel('生成计划').click()
        const modal = page.getByRole('dialog', { name:'确认初步方案' })
        const button = (name:string) => modal.getByRole('button', { name, exact:true })
        async function tabTo(name:string) {
          const target = button(name)
          for (let i = 0; i < 6; i++) {
            await page.keyboard.press('Tab')
            if (await target.evaluate(el => el.matches(':focus'))) break
          }
          await expect(target).toBeFocused()
          await expect(target).toBeInViewport()
        }
        const approve = button('批准并构建')
        const source = modal.getByLabel('方案正文')
        for (const round of [1,2]) {
          const brief = proposal(round)
          if (round === 1) await page.getByRole('button', { name:'查看初步方案' }).click()
          await expect(modal).toContainText(brief.goal)
          await expect(approve).toBeDisabled()
          const map = modal.getByRole('region', { name:'应用分区与协作路径' })
          if (width < 600) await map.locator('summary').first().click()
          await expect(map.locator('li:visible')).toHaveCount(7)
          await map.locator('summary').last().click()
          await expect(map.locator('li:visible')).toHaveCount(20)
          const boundary = modal.locator('.review-boundary')
          await boundary.locator('summary').click()
          await expect(boundary.getByText(brief.limits[3]!)).toBeVisible()
          const overflow = await modal.locator('li, button, legend, .review-goal, .review-layout').evaluateAll(nodes =>
            nodes.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.tagName + '.' + el.className))
          expect(overflow).toEqual([])
          await button('待答 2 题').click()
          await expect(modal.getByRole('group', { name:'索引格式' })).toBeFocused()
          await page.keyboard.press('Tab')
          await expect(button(longChoice)).toBeFocused()
          await expect(button(longChoice)).toBeInViewport()
          await page.keyboard.press('Enter')
          await button('待答 1 题').click()
          await expect(modal.getByRole('group', { name:'排序方式' })).toBeFocused()
          await modal.getByLabel('自定义回答 2').fill('按出版年份')
          await expect(approve).toBeEnabled()
          expect(await modal.evaluate(el => [document.documentElement.scrollWidth, el.scrollWidth - el.clientWidth])).toEqual([width,0])
          await modal.locator('.review-source summary').click()
          await expect(source).toHaveValue(planText(brief))
          if (round === 1) {
            await source.fill('')
            await expect(modal.getByRole('alert')).toContainText('填写方案正文')
            const alert = modal.getByRole('alert')
            await alert.scrollIntoViewIfNeeded()
            await expect(alert).toBeInViewport()
            await expect(approve).toBeDisabled()
            await source.fill(planText(brief) + '\n允许撤销归档')
            await modal.getByLabel('方案反馈').fill('补充恢复步骤')
            await tabTo('按反馈重拟')
            await button('按反馈重拟').click({ trial:true })
            await page.keyboard.press('Enter')
          } else {
            await modal.getByLabel('方案反馈').focus()
            await tabTo('批准并构建')
          }
        }
        await approve.click()
        await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页')
        const answers = '\n索引格式：' + longChoice + '\n排序方式：按出版年份'
        expect(inputs[1]!.instruction).toContain(planText(proposal(1)) + '\n允许撤销归档' + answers)
        expect(inputs[1]!.instruction).toContain('补充恢复步骤')
        expect(inputs[2]!.plan).toBe(planText(proposal(2)) + answers)
      } finally {
        await close()
        await db.drop(true)
      }
    })
  })
}
