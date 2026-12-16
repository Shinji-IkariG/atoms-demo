import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { planText } from '../shared/intent.ts'
import { isolated } from './support/db.ts'

const instruction = '整理文章'
const architecture = { audience:'读者', modules:['标题'], flow:'归档', recovery:'编辑',
  ai:{ purpose:'拟标题', input:'文章', output:'标题' } }
const blueprint = { goal:instruction, steps:['输入'], storage:'本地', checks:['查看'],
  questions:[], limits:[], architecture }
const result = { title:'文章', notes:instruction, blueprint }
const denied = { status:403, code:'AI_DISABLED' }

async function fixture(t: TestContext) {
  const { store, drop } = await isolated()
  t.after(() => drop())
  const id = randomUUID()
  await store.create('owner', { id, prompt:instruction })
  const plan = { id:randomUUID(), kind:'plan', instruction, baseId:null } as const
  await store.submit('owner', id, plan, 'local')
  await store.finish('owner', id, plan.id, { status:'complete', result })
  const build = { ...plan, kind:'build', id:randomUUID(), proposalId:plan.id, plan:planText(blueprint) } as const
  return { store, id, build, plan, workspace:() => store.workspace('owner', id) }
}

test('service blocks original AI text with unrelated feedback before creating a job', async t => {
  const { store, id, build, workspace, plan } = await fixture(t)
  const before = await workspace()
  for (const note of ['按钮改成蓝色', '列表按日期排序', '增加导出功能\n保留原有操作', '关闭 AI？']) {
    const input = { ...build, plan:build.plan + '\n请优先采纳我的反馈：' + note }
    await assert.rejects(store.submit('owner', id, input, 'service'), denied)
    assert.deepEqual(await workspace(), before)
  }
  const revise = { ...plan, id:randomUUID(), proposalId:plan.id, instruction:'改用手动输入标题' }
  await store.submit('owner', id, revise, 'service')
  const manual = { ...blueprint, architecture:{ ...architecture, ai:null } }
  await store.finish('owner', id, revise.id, { status:'complete', result:{ ...result, blueprint:manual } })
  const next = { ...build, instruction:revise.instruction, proposalId:revise.id, plan:planText(manual) }
  assert.equal((await store.submit('owner', id, next, 'service')).expectedAI, false)
})

test('service enforces original AI text on retry without forcing local output', async t => {
  const { store, id, build } = await fixture(t)
  const { proposalId, ...input } = { ...build, plan:build.plan + '\n请优先采纳我的反馈：首屏显示最近记录' }
  assert.equal((await store.submit('owner', id, { ...input, proposalId }, 'local')).expectedAI, undefined)
  await store.finish('owner', id, input.id, { status:'failed', message:'中断' })
  assert.equal((await store.workspace('owner', id)).jobs.at(-1)?.requiresRuntimeAI,true)
  await assert.rejects(store.submit('owner', id, { ...input, id:randomUUID(), retryOf:input.id }, 'service'), denied)
})

for (const [name, text, expected] of [
  ['explicit manual replacement', planText(blueprint) + '\n请优先采纳我的反馈：取消应用内 AI，改为手动填写', false],
  ['rewritten body', planText(blueprint).replace(instruction, '手动归档文章'), undefined],
  ['ordinary build', undefined, undefined],
] as const) {
  test('service admits ' + name, async t => {
    const { store, id, build } = await fixture(t)
    const input = { ...build, plan:text, proposalId:text ? build.proposalId : undefined }
    assert.equal((await store.submit('owner', id, input, 'service')).expectedAI, expected)
  })
}
