import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contentBrief, contentRequest, contentOutput, contentResponse } from '../shared/content.ts'
import { blueprint } from '../shared/intent.ts'
import { randomUUID } from 'node:crypto'

test('content consent binds an exact minimum payload and never accepts model parameters', () => {
  const prompt = { instruction:'用两句话介绍', input:'  山谷书店\n\t周六开业  ' }
  const valid = { ...prompt, id:randomUUID(), revision:1, confirmed:true }
  assert.deepEqual(contentRequest.parse(valid), valid)
  assert.deepEqual(contentBrief.parse(prompt), prompt)
  assert(!contentBrief.safeParse(valid).success)
  for (const extra of [
    { id:'x' }, { revision:0 }, { revision:1.5 }, { confirmed:false }, { confirmed:undefined },
    { model:'a' }, { projectId:valid.id }, { input:'\u202eother' }, { input:'\0' }, { input:' ' },
    { input:'\ud800' }, { input:'🪴'.repeat(2001) }, { instruction:'a'.repeat(601) },
  ]) assert(!contentRequest.safeParse({ ...valid, ...extra }).success)
  const text = 'a'.repeat(6000)
  assert(contentResponse.safeParse({ id:valid.id,text }).success)
  assert(!contentOutput.safeParse({ text:text+'!' }).success)
  assert(!contentOutput.safeParse({ text, html:'' }).success)
})
test('old briefs still parse and v6 architecture separates local modules from requested AI', () => {
  const before = { goal:'改文案', steps:['写正文'], storage:'暂存', checks:['能编辑'], limits:[], questions:[] }
  const local = { audience:'编辑', modules:['编辑器保留原稿'], flow:'输入正文后编辑保存', ai:null, recovery:'保持旧稿' }
  const ai = { purpose:'调整语气', input:'本次原稿', output:'新文案' }
  assert.deepEqual(blueprint.parse(before), before)
  for (const architecture of [local, { ...local, ai }]) {
    assert.deepEqual(blueprint.parse({ ...before, architecture }).architecture, architecture)
  }
  assert(!blueprint.safeParse({ ...before, architecture:{ ...local, ai:{ ...ai, url:'x' } } }).success)
})
