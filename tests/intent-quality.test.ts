import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contentPrompt } from '../bridge/content.ts'
import { promptFor } from '../bridge/prompt.ts'

const current = { html: '<main id="existing"></main>', css: '', js: 'const rows = window.appStore.get("rows", [])' }
const brief = { original: '抽取并分类', instruction: '修改后重算，确认后保存', current }

test('mixed plans and edits route individual stages and retain the active source', () => {
  for (const kind of ['plan', 'build'] as const) {
    const prompt = promptFor({ ...brief, kind })
    assert.match(prompt, /fixed copy.*fresh output per submission/)
    assert.match(prompt, /semantic classification.*arithmetic local.*human corrections.*explicit save/)
    assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)!).previousFiles, current)
  }
})

test('generated drafts support offline correction and isolate stale responses', () => {
  const prompt = promptFor({ ...brief, kind: 'build' })
  assert.match(prompt, /manual and generated drafts.*without another model call.*Only explicit save/)
  assert.match(prompt, /source change invalidate.*ignore late responses.*stable IDs/)
  const content = contentPrompt({ instruction: '按字段抽取', input: '  未知  ' })
  assert.match(content, /只依据本次素材.*证据不足.*不补值/)
})
