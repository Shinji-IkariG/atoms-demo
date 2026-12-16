import assert from 'node:assert/strict'
import { test } from 'node:test'
import { promptFor } from '../bridge/prompt.ts'

const brief = { original: '制作清单', instruction: '保存条目', current: null }

test('plan and build distinguish project storage from offline exports without requiring persistence', () => {
  for (const kind of ['plan', 'build'] as const) {
    const prompt = promptFor({ ...brief, kind })
    assert.match(prompt, /Online project data is shared across versions/)
    assert.match(prompt, /Offline HTML exports start empty.*local browser/)
    assert.match(prompt, /Before the first save.*cross-version sharing visible/)
    assert.match(prompt, /Skip storage for display-only pages/)
    assert.match(prompt, /below 95 KB.*Never use localStorage, sessionStorage/)
  }
})

test('build gates committed UI and success on acceptance and keeps failed edits recoverable', () => {
  const prompt = promptFor({ ...brief, kind: 'build' })
  assert.match(prompt, /check appStore\.set inside try\/catch/)
  assert.match(prompt, /Only on true update committed state, clear inputs or show success/)
  assert.match(prompt, /On false or exception, clear stale success, show a visible save error/)
  assert.match(prompt, /preserve editable input and prior records, and allow retry/)
  assert.match(prompt, /On false explain the capacity limit/)
  assert.match(prompt, /Never autosave drafts/)
})
