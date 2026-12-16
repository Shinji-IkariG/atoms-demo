import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { generationBudget } from '../bridge/review-budget.ts'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const { brief, candidate } = reviewCases[3]!
const current = candidate.files
const js = current.js.replace('[...load(), text]', 'load().includes(text) ? load() : [...load(), text]')
const changed = { ...candidate, files: { ...current, js } }

async function revise(instruction: string, late = false) {
  let now = 0
  const budget = generationBudget(new AbortController().signal, () => now)
  const phases: string[] = []
  const reviews: string[] = []
  const result = await createProduct({ ...brief, instruction, current }, (prompt, _, __, stage) =>
    budget.run(stage, async () => {
      phases.push(stage)
      if (stage === 'review') {
        reviews.push(prompt)
        return '{"issues":[]}'
      }
      if (late) now = JOB_TIMEOUT - 25_000
      return JSON.stringify(changed)
    }), budget.signal)
  assert.ok('files' in result)
  assert.deepEqual(result.files, changed.files)
  return { phases, reviews, result }
}

for (const instruction of [
  '更正已确认的事项后重新计算汇总',
  '批量更新多条交班记录',
  '保存后同步更新值班表和交班簿',
  '提交事项时按内容去重',
  '调整列表间距，同时批量保存事项',
  '保存时不要重复写入',
]) {
  test(instruction, async () => {
    const { phases, reviews } = await revise(instruction)
    assert.deepEqual(phases, ['compose', 'review'])
    const payload = JSON.parse(reviews[0]!.split('\n').at(-1)!)
    assert.equal(payload.brief.instruction, instruction)
    assert.deepEqual(payload.brief.current, current)
    assert.deepEqual(payload.candidate.files, changed.files)
    assert.ok(payload.evidence.structure)
  })
}

for (const instruction of ['只改批量导入按钮颜色', '调整汇总排版', '调整批量导入按钮大小', '给记录列表增加筛选控件']) {
  test(instruction, async () => {
    assert.deepEqual((await revise(instruction)).phases, ['compose'])
  })
}

test('时间不足时保留校验通过的追改，不发起复核调用', async () => {
  const { phases, result } = await revise('提交事项时按内容去重', true)
  assert.deepEqual(phases, ['compose'])
  assert.match(result.notes, /时间不足/)
})

test('增量修改沿用原存储键和已有列表，复核看到应用补丁后的源码', async () => {
  const base = { ...current, css: current.css + ' '.repeat(28_000) }
  const phases: string[] = []
  const { files, suggestions, ...design } = candidate
  const result = await createProduct({ ...brief, current: base, instruction: '提交事项时按内容去重' },
    async (prompt, _, __, stage) => {
      phases.push(stage)
      if (stage === 'review') {
        assert.equal(JSON.parse(prompt.split('\n').at(-1)!).candidate.files.js, js)
        return '{"issues":[]}'
      }
      return JSON.stringify({ ...design, patch: { edits: [{
        file: 'js', find: '[...load(), text]', replace: 'load().includes(text) ? load() : [...load(), text]',
      }] } })
    }, new AbortController().signal)
  assert.deepEqual(phases, ['compose', 'review'])
  assert.ok('files' in result)
  assert.deepEqual(result.files, { ...base, js })
})
