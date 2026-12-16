import assert from 'node:assert/strict'
import test from 'node:test'
import { studioBuild } from '../bridge/studio/delivery.ts'
import { readComposition } from '../bridge/studio/compile.ts'
import { operationsExamples } from '../server/operations-examples.ts'

const seed = readComposition(operationsExamples.editorial.result.files)!
test('time and calendar commitments stay visible in a fully populated six-check composition', () => {
  const full = studioBuild(seed)
  const b = full.blueprint!
  assert.ok(b.checks.length <= 6)
  assert.ok(b.checks.some(text => /3 秒、4 秒.*6 秒.*7 秒.*10 秒/.test(text)))
  assert.ok(b.checks.some(text => /执行结果/.test(text)))
  assert.ok(b.checks.some(text => /上周.*本周.*50 个百分点.*样本/.test(text)))
  assert.ok(b.checks.some(text => /本周.*执行结果/.test(text)))
  assert.ok(!full.suggestions?.some(item=>/增加本周视图/.test(item.label)))
  assert.ok(b.checks.some(text => /取消/.test(text)))
  assert.deepEqual(readComposition(full.files),seed)
  assert.match(full.files.js,/逐镜输出/)
  for (const key of ['js','css','html'] as const) {
    assert.equal(readComposition({...full.files,[key]:full.files[key]+' '}),null)
  }
})
test('reduced formats only advertise available checks and runtime capabilities', () => {
  for (const id of ['article','script','video']) {
    const studio = {...seed.studio, calendar:false,ai:false,insights:false,
      formats:seed.studio.formats.filter(f=>f.id===id)}
    const built = studioBuild({studio,topicsDesk:false},true)
    const b=built.blueprint!
    assert.equal(b.architecture!.ai,null)
    assert.equal(b.checks.some(text=>text.includes('总时长')),id!=='article')
    assert.doesNotMatch(b.checks.join(' '),/另一种体裁|衍生稿|执行结果|样本|授权/)
    assert.doesNotMatch(built.files.js,/逐镜输出/)
  }
})
