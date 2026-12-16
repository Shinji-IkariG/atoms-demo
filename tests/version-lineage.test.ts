import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { registerHooks } from 'node:module'
import { before, test } from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { agentBrief, type StartJob } from '../shared/contracts.ts'
import { planText } from '../shared/intent.ts'
import { isolated } from './support/db.ts'

// Only the SDK dependency is replaced. Keep the real thread adapter and stream handling.
const prompts: string[] = []
let response = ''
export class Codex {
  startThread() {
    return {
      runStreamed(prompt: string) {
        prompts.push(prompt)
        return { events: [
          { type: 'turn.started' },
          { type: 'item.completed', item: { type: 'agent_message', text: response } },
          { type: 'turn.completed' },
        ] }
      },
    }
  }
}

let runCodex: typeof import('../bridge/sdk.ts').runCodex
before(async () => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === '@openai/codex-sdk') return { shortCircuit: true, url: import.meta.url }
      return next(specifier, context)
    },
  })
  try {
    assert.equal((await import('@openai/codex-sdk')).Codex, Codex)
    runCodex = (await import('../bridge/sdk.ts')).runCodex
  } finally {
    hooks.deregister()
  }
})

const original = '制作阅读计数器'
const blueprint = {
  goal: '记录阅读页数', steps: ['点击增加页数'], checks: ['显示累计页数'],
  storage: '本地保存', limits: ['只统计整页'], questions: [],
  architecture: {
    audience: '读者', modules: ['阅读登记', '页数汇总'], flow: '登记后刷新汇总',
    ai: null, recovery: '保留上次页数',
  },
}
const first = {
  title: '阅读', notes: '首版说明', blueprint,
  files: {
    html: '<section><button id="add">增加</button></section><section><output>0</output></section>',
    css: 'button{color:black}',
    js: "document.querySelector('button').onclick=()=>document.querySelector('output').value++",
  },
  scenario: { name: '增加页数', steps: [
    { action: 'click' as const, selector: '#add', value: '' },
    { action: 'contains' as const, selector: 'output', value: '1' },
  ] },
}
const second = {
  ...first, notes: '二版说明', files: { ...first.files, css: 'button{color:purple}' },
  blueprint: { ...blueprint, goal: '紫色阅读登记' }, scenario: { ...first.scenario, name: '紫色按钮测试' },
}
const third = { ...first, files: { ...first.files, css: 'output{font-size:24px}' } }

for (const legacy of [false, true]) {
  test('follow-ups use the selected ancestor after restore: ' + (legacy ? 'legacy' : 'approved'), async t => {
    const { store, drop } = await isolated()
    t.after(() => drop())
    const owner = randomUUID(), id = randomUUID()
    await store.create(owner, { id, prompt: original })
    const workspace = () => store.workspace(owner, id)
    async function run(input: Omit<StartJob, 'id'>, reply: object) {
      const job = { ...input, id: randomUUID() }
      const { brief } = await store.submit(owner, id, job)
      assert.ok(brief)
      const before = prompts.length
      response = JSON.stringify(reply)
      const result = await createProduct(agentBrief.parse(brief), (prompt, schema, effort) =>
        runCodex(prompt, schema, t.signal, () => {}, 'local', effort), t.signal)
      assert.equal(prompts.length, before + 1)
      const raw = prompts[before]!
      assert.doesNotMatch(raw, /saved-record-|首版说明|二版说明|草案备注/)
      const done = await store.finish(owner, id, job.id, { status: 'complete', result })
      assert.equal(done.baseId, job.baseId)
      return { id: job.id, context: JSON.parse(raw.split('\n').at(-1)!), raw }
    }

    const initial = { instruction: original, baseId: null }
    let v1: string
    if (legacy) {
      // Older builds predate the SDK requirement for a blueprint.
      v1 = randomUUID()
      await store.submit(owner, id, { ...initial, id: v1, kind: 'build' })
      await store.finish(owner, id, v1, { status: 'complete', result: { ...first, blueprint: null } })
    } else {
      const proposal = await run({ ...initial, kind: 'plan' },
        { shape: 'focused', title: first.title, notes: '草案备注', blueprint })
      const plan = planText(blueprint)
      const built = await run({ ...initial, kind: 'build', proposalId: proposal.id, plan }, first)
      assert.equal(built.context.approvedPlan, plan)
      v1 = built.id
    }
    const baseline = {
      projectGoal: original, previousFiles: first.files, previousCheck: first.scenario,
      previousBlueprint: legacy ? null : blueprint,
    }
    await store.save(owner, id, { versionId: v1, revision: 0, values: { page: 'saved-record-one' } })
    const v2 = await run({ kind: 'build', baseId: v1, instruction: '按钮改紫色', selection: '#add' }, second)
    assert.deepEqual(v2.context, { ...baseline, request: '按钮改紫色', selectedElement: '#add' })
    const data = await store.save(owner, id, { versionId: v2.id, revision: 1, values: { page: 'saved-record-two' } })
    assert.deepEqual((await store.version(owner, id, v1)).files, first.files)
    assert.equal((await workspace()).active?.id, v2.id)
    const follow = await run({ kind: 'plan', baseId: v2.id, instruction: '改用圆角' },
      { shape: 'focused', title: first.title, notes: '草案备注', blueprint: second.blueprint })
    assert.deepEqual(follow.context, {
      projectGoal: original, request: '改用圆角', previousFiles: second.files,
      previousCheck: second.scenario, previousBlueprint: second.blueprint,
    })
    await store.restore(owner, id, v1, v2.id)
    assert.equal((await workspace()).active?.id, v1)
    const v3 = await run({ kind: 'build', baseId: v1, instruction: '放大页数', selection: 'output' }, third)
    assert.deepEqual(v3.context, { ...baseline, request: '放大页数', selectedElement: 'output' })
    assert.doesNotMatch(v3.raw, /按钮改紫色|紫色阅读登记|紫色按钮测试|purple|改用圆角/)
    const state = await workspace()
    assert.equal(state.active?.id, v3.id)
    assert.deepEqual(state.active?.files, third.files)
    assert.deepEqual(state.versions.map(v => [v.number, v.id]), [[3, v3.id], [2, v2.id], [1, v1]])
    assert.deepEqual(state.data, data)
  })
}
