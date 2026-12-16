import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentBuild, agentPlan, nextStep } from '../shared/contracts.ts'

const base = { title:'记录簿', notes:'登记后可以筛选。', files:{ html:'<main>登记</main>', css:'', js:'' } }
const idea = { label:' 记住筛选 ', instruction:' 下次打开时，请恢复上次使用的筛选条件。 ' }
test('next actions are short labelled text, distinct from a plan or recorded action', () => {
  assert.deepEqual(nextStep.parse(idea), {label:'记住筛选', instruction:'下次打开时，请恢复上次使用的筛选条件。'})
  const current = agentBuild.parse({ ...base, suggestions:[idea] })
  assert.equal(current.suggestions?.length, 1)
  assert.ok(!agentPlan.safeParse({ title:base.title, notes:base.notes, suggestions:[idea]}).success)
})
test('legacy results and invalid optional ideas keep valid application source', () => {
  assert.equal(agentBuild.parse(base).suggestions, undefined)
  for (const suggestions of [null, [idea,idea,idea], [{}], [{...idea,label:' '}], [{...idea,label:'a'.repeat(25)}],
    [{...idea,instruction:'b'.repeat(241)}], [{...idea,href:'extra'}], [{...idea,label:'\0'}]]) {
    const current = agentBuild.parse({ ...base, suggestions })
    assert.equal(current.suggestions, null)
    assert.deepEqual(current.files,base.files)
  }
  assert.ok(!agentBuild.safeParse({ ...base, files:{}, suggestions:[idea] }).success)
})
test('suggestions degrade as a group and fit UTF-16 inputs after trimming', () => {
  const max = { label:'🎵'.repeat(12), instruction:'🎵'.repeat(120) }
  assert.deepEqual(agentBuild.parse({...base, suggestions:[]}).suggestions, [])
  const result = agentBuild.parse({...base, suggestions:[idea,max]})
  assert.deepEqual(result.suggestions?.[1], max)
  for (const invalid of [{...max, label:max.label+'!'}, {...max, instruction:max.instruction+'!'},
    {...max, label:'\uD800'}]) {
    assert.equal(agentBuild.parse({...base, suggestions:[max,invalid]}).suggestions, null)
  }
})
