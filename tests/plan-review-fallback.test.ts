import assert from 'node:assert/strict'
import test from 'node:test'
import { designProduct } from '../bridge/product-design.ts'

const brief = { kind:'plan' as const, current:null, original:'每组最多 8 项', instruction:'改为每组最多 5 项' }
const pending = { question:'超出上限怎么办？', choices:['拒绝添加', '另建一组'] }
const draft = { title:'分组', notes:'请核对分组规则', blueprint:{
  goal:'分组', steps:['添加项目'], checks:['每组最多 8 项'], storage:'本地保存', limits:[],
  questions:[pending], architecture:{ audience:'个人', modules:['分组'], flow:'添加', ai:null, recovery:'重试' },
} }

async function review(questions: typeof pending[], shape = 'linked') {
  const revised = { ...draft, notes:'已调整上限', blueprint:{ ...draft.blueprint, checks:['每组最多 5 项'], questions } }
  const result = await designProduct(brief, async (prompt, _, __, phase) => {
    if (phase === 'discovery') return JSON.stringify({...draft, shape})
    assert.ok(prompt.includes('Keep latest explicit numeric edits.'))
    assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)!), {brief, draft})
    return JSON.stringify(revised)
  })
  return {result, revised}
}

test('discarding edits after a dropped or translated blocker identifies the retained draft', async () => {
  for (const questions of [[], [{ question:'What happens above the limit?', choices:['Reject', 'Start another group'] }]]) {
    const {result} = await review(questions)
    assert.ok(result.notes.startsWith('复核遗漏或改动了待答问题，未采纳复核结果。'))
    assert.ok(result.notes.endsWith(draft.notes))
    assert.deepEqual({...result, notes:draft.notes}, draft)
  }
})

test('review can apply a revised limit while preserving the pending choice', async () => {
  for (const shape of ['linked', 'platform']) {
    const {result, revised} = await review([{...pending, choices:[...pending.choices].reverse()}], shape)
    assert.deepEqual(result, revised)
  }
})
