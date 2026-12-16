import assert from 'node:assert/strict'
import test from 'node:test'
import { promptFor } from '../bridge/prompt.ts'
import { createProduct } from '../bridge/product.ts'
import { planText, type Blueprint } from '../shared/intent.ts'
import { feedbackLabel, revisionRequest } from '../web/src/revision.ts'

const cases = [
  {
    guide: [false, false],
    goal: 'Shared board workspace with linked products, stock and orders',
    initial: 'The entire board is read-only.',
    feedback: 'Allow owners to change stock. Keep visitors limited to viewing.',
    revised: 'Owners can change stock. Visitors can only view products and stock.',
  },
  {
    guide: [true, false],
    goal: '共享展板工作台，关联商品、库存和订单',
    initial: '访客只能查看商品和库存，维护者可以修改库存。',
    feedback: '取消访客只读限制，允许访客修改库存，其他权限保持不变。',
    revised: '访客和维护者都可以修改库存。',
  },
  {
    guide: [true, true],
    goal: 'Quote catalog workspace with linked customers, quotes and orders',
    initial: 'Members can only view their own quotes. Owners can edit all quotes.',
    feedback: 'Members may edit quotes but still only see their own records.',
    revised: 'Members can view and edit their own quotes only. Owners can edit all quotes.',
  },
  {
    guide: [true, true],
    goal: '报价目录工作台，关联客户、报价和订单',
    initial: '成员只查自己的报价，也可修改自己的报价。',
    feedback: 'Make the entire catalog view-only for all roles.',
    revised: '所有角色只读，成员仍只查自己的报价。',
  },
] as const

for (const { goal, initial, feedback, revised, guide } of cases) {
  test(goal, async () => {
    const original = goal + '。' + initial
    async function plan(instruction: string, audience: string, expectGuide: boolean) {
      const blueprint: Blueprint = {
        goal, architecture: {
          audience, modules: ['目录', '详情', '关联订单'], flow: '从目录打开详情并查看关联订单',
          ai: null, recovery: '重新选择记录',
        },
        steps: ['选择记录', '查看详情', '核对订单'], storage: '本地示例数据',
        checks: ['详情与选择一致', '订单关联正确'], limits: ['仅界面演示，无服务端鉴权'], questions: [],
      }
      const prompts: string[] = []
      const result = await createProduct({ kind: 'plan', original, instruction, current: null },
        async (prompt, _schema, _effort, phase) => {
          assert.equal(phase, 'discovery')
          prompts.push(prompt)
          return JSON.stringify({ shape: 'platform', title: '目录', notes: '查看详情', blueprint })
        }, new AbortController().signal)
      assert.equal(prompts.length, 1)
      const [rules, input] = prompts[0]!.split('Here is the complete input as JSON:')
      assert.equal(JSON.parse(input!).request, instruction)
      assert.ok(rules!.includes('latest explicit feedback and free-text revisions override earlier assumptions'))
      // The domain lens can suppress platform guidance even for a revoked restriction.
      if (expectGuide || rules!.includes('interacting responsibilities')) {
        assert.ok(rules!.includes('apply the latest permissions per role'))
        assert.ok(rules!.includes('read-only roles check viewing without writes'))
        assert.ok(rules!.includes('Own-record filters alone do not forbid edits'))
        assert.ok(rules!.includes('Never claim server enforcement'))
      }
      assert.ok(!rules!.includes('For connected work, change a record'))
      assert.equal(result.blueprint?.architecture?.audience, audience)
      return planText(result.blueprint!)
    }

    const first = await plan(original, initial, guide[0])
    assert.ok(first.includes(initial))
    const next = await plan(revisionRequest(first + '\n' + feedbackLabel + feedback), revised, guide[1])
    assert.ok(next.includes(revised))
    assert.ok(!next.includes(initial))
    const build = promptFor({ kind: 'build', original, instruction: original, current: null, plan: next })
    const [rules, input] = build.split('Here is the complete input as JSON:')
    assert.equal(JSON.parse(input!).approvedPlan, next)
    assert.ok(rules!.includes('approvedPlan is the final user-edited scope'))
  })
}
