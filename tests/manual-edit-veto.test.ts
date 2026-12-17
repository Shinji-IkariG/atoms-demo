import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { approvedMode } from '../server/approved-mode.ts'
import { createRunner } from '../server/runner.ts'
import type { StartJob } from '../shared/contracts.ts'
import { planText } from '../shared/intent.ts'
import { isolated } from './support/db.ts'

const architecture = {
  audience:'作者', modules:['标题'], flow:'填写笔记', recovery:'重新编辑',
  ai:{ purpose:'生成标题', input:'笔记', output:'标题' },
}
const proposal = {
  goal:'整理笔记', steps:['添加笔记'], storage:'本地', checks:['显示标题'], limits:[],
  questions:[], architecture,
}
const feedback = planText(proposal) + '\n请优先采纳我的反馈：'
const veto = '关闭应用内 AI，改为手动编辑'

test('manual editing binds only an explicit global AI shutdown', () => {
  for (const note of [
    '改为手动编辑', '关闭标题 AI，改为手动编辑', '关闭应用内 AI，标题改为手动编辑',
    '如果离线就' + veto, '“' + veto + '”', veto + '\n保留摘要 AI',
    veto + '，但允许使用 AI', '允许应用内 AI，改为手动编辑',
  ]) assert.equal(approvedMode(proposal, feedback + note), undefined, note)
  for (const note of [veto, '请关闭应用内 AI，全部改为手动编辑，谢谢。', '关闭应用内 AI，改为手动输入']) {
    assert.equal(approvedMode(proposal, feedback + note), false, note)
  }
})

for (const editing of [false, true]) {
  test('manual edit veto survives retry on ' + (editing ? 'an existing AI version' : 'first build'), async t => {
    const { store, drop } = await isolated()
    let withAI = true
    const runner = createRunner(store, {
      mode:'local', ready:async () => true,
      async generate() {
        return {
          title:'笔记', notes:'完成',
          blueprint:{ ...proposal, architecture:{ ...architecture, ai:withAI ? architecture.ai : null } },
          files:{ html:'<main>笔记</main>', css:'', js:withAI ? 'window.appAI.generate({})' : '' },
        }
      },
    })
    t.after(async () => { await runner.close(); await drop() })
    const owner = 'owner', id = randomUUID(), proposalId = randomUUID()
    await store.create(owner,{ id, prompt:proposal.goal })
    async function run(input: StartJob) {
      await runner.start(owner,id,input)
      for (let i=0; i<200; i++) {
        const job = await store.job(owner,id,input.id)
        if (job.status !== 'running') return job
        await new Promise(resolve => setTimeout(resolve,10))
      }
      assert.fail('job did not settle')
    }
    const baseId = editing ? randomUUID() : null
    if (baseId) {
      const initial = await run({ id:baseId, instruction:proposal.goal, kind:'build', baseId:null })
      assert.equal(initial.status,'complete',initial.notes)
      assert.ok((await store.workspace(owner,id)).active?.contentAI)
    }
    const previous = (await store.workspace(owner,id)).active
    const context = { instruction:editing ? '修改标题编辑方式' : proposal.goal, baseId }
    await store.submit(owner,id,{ ...context, id:proposalId, kind:'plan' })
    await store.finish(owner,id,proposalId,{
      status:'complete', result:{ title:'笔记', notes:'方案', blueprint:proposal },
    })
    const build = { ...context, kind:'build' as const, plan:feedback + veto }
    const first = randomUUID(), retry = randomUUID()
    for (const input of [{ id:first, proposalId }, { id:retry, retryOf:first }]) {
      const job = await run({ ...build, ...input })
      assert.equal(job.status,'failed',job.notes)
      assert.match(job.notes,/应用内 AI 关闭/)
      assert.deepEqual((await store.workspace(owner,id)).active,previous)
    }
    withAI = false
    const last = randomUUID()
    const result = await run({ ...build, id:last, retryOf:retry })
    assert.equal(result.status,'complete',result.notes)
    const { active } = await store.workspace(owner,id)
    assert.equal(active?.id,last)
    assert.ok(!active.contentAI)
  })
}
