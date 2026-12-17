import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Workspace } from '../shared/contracts.ts'
import { recall, reconcileComposer, remember } from '../web/src/client.ts'

test('清空后保留未确认任务，匹配工作区后释放重试信息且不恢复文案', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const data = new Map<string, string>()
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else Reflect.deleteProperty(globalThis, 'sessionStorage')
  })
  const draft = {
    prompt: '', id: 'project', requestId: 'job', sent: '保存文字', kind: 'build',
    submitted: { prompt: '保存文字', theme: '', mode: 'build' },
  }
  remember('new', draft)
  const workspace = (id: string) => ({
    project: { id: draft.id }, jobs: [{ id, kind: draft.kind, instruction: draft.sent }],
  } as Workspace)
  reconcileComposer(workspace('other'))
  assert.deepEqual(recall('new', null), draft)
  reconcileComposer(workspace('job'))
  assert.deepEqual(recall('new', null), { prompt: '', id: '' })
})
