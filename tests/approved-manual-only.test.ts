import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { approvedMode } from '../server/approved-mode.ts'
import { connect } from '../server/database.ts'
import { createRunner } from '../server/runner.ts'
import type { StartJob } from '../shared/contracts.ts'
import { planText, type Blueprint } from '../shared/intent.ts'
import { isolated } from './support/db.ts'

const proposal: Blueprint = {
  goal:'整理笔记', steps:['添加笔记'], storage:'本地', checks:['显示标题'], limits:[],
  questions:[{ question:'排序', choices:['按日期','按标题'] }],
  architecture:{
    audience:'作者', modules:['标题','摘要'], flow:'填写笔记', recovery:'重新编辑',
    ai:{ purpose:'整理笔记', input:'笔记', output:'标题与摘要' },
  },
}

const off = [
  '取消应用内AI，全部改手动填写', '关闭应用内 AI。', '禁用运行时 AI',
  '请去掉所有 AI 功能！', '不用 AI，仅手工', '移除 AI，全部手写',
  '关掉全部应用内 AI', '取消 AI，全部改为手工录入。',
]
const open = [
  '“关闭应用内 AI”', '示例：取消 AI，全部手写', '只关闭标题 AI，摘要保留',
  '关闭应用内 AI 摘要', '难道要取消 AI？', '关闭应用内 AI？',
  '不要取消 AI', '不关闭应用内 AI', '取消 AI 的关闭计划', '关闭 AI，保留摘要 AI',
  '开启应用内 AI', '全部改手工录入', '关闭 AI\n保留 AI', '暖色布局，移除 AI',
]

for (const note of [...off,...open]) {
  test('manual approval boundary ' + JSON.stringify(note), async t => {
    const { store, schema, drop } = await isolated()
    const pool = connect(schema)
    let withAI = true
    const runner = createRunner(store,{
      mode:'service', ready:async () => true,
      async generate() {
        const architecture = proposal.architecture!
        return {
          title:'笔记', notes:'完成',
          blueprint:{ ...proposal, questions:[], architecture:{ ...architecture, ai:withAI ? architecture.ai : null } },
          files:{ html:'<main>笔记</main>', css:'', js:withAI ? 'window.appAI.generate({})' : '' },
        }
      },
    })
    t.after(async () => { await runner.close(); await pool.end(); await drop() })
    const owner = 'owner', id = randomUUID(), proposalId = randomUUID()
    const context = { instruction:proposal.goal, baseId:null }
    await store.create(owner,{ id, prompt:proposal.goal })
    await store.submit(owner,id,{ ...context, id:proposalId, kind:'plan' })
    await store.finish(owner,id,proposalId,{
      status:'complete', result:{ title:'笔记', notes:'方案', blueprint:proposal },
    })
    const plan = planText(proposal) + '\n排序：按日期\n请优先采纳我的反馈：' + note
    const input: StartJob = { ...context, id:randomUUID(), kind:'build', proposalId, plan }
    async function run(request: StartJob) {
      await runner.start(owner,id,request)
      for (let i=0; i<200; i++) {
        const job = await store.job(owner,id,request.id)
        if (job.status !== 'running') return job
        await new Promise(resolve => setTimeout(resolve,10))
      }
      assert.fail('job did not settle')
    }
    const job = await run(input)
    const { rows } = await pool.query('SELECT approval FROM jobs WHERE id=$1',[input.id])
    if (open.includes(note)) {
      assert.equal(rows[0].approval,null)
      assert.equal(job.status,'complete',job.notes)
      return
    }
    assert.equal(rows[0].approval?.expectedAI,false)
    assert.equal(job.status,'failed')
    assert.match(job.notes,/应用内 AI 关闭/)
    const retry = { ...input, id:randomUUID(), proposalId:undefined, retryOf:input.id }
    assert.equal((await run(retry)).status,'failed')
    withAI = false
    assert.equal((await run({ ...retry, id:randomUUID(), retryOf:retry.id })).status,'complete')
    assert.ok(!(await store.workspace(owner,id)).active?.contentAI)
  })
}

test('a shutdown note cannot restore missing plan or answer provenance', () => {
  const base = planText(proposal)
  const note = '\n请优先采纳我的反馈：关闭应用内 AI'
  const answer = '\n排序：按日期'
  for (const prefix of [base, base + '\n排序：自定义', '改写' + base + answer, base + answer + '\n引用如下']) {
    assert.equal(approvedMode(proposal,prefix + note),undefined)
  }
  const legacy = { ...proposal, architecture:undefined }
  assert.equal(approvedMode(legacy,planText(legacy) + answer + note),undefined)
  assert.equal(approvedMode(proposal,base + answer + '\n请优先采纳我的反馈：暖色布局，全部手工录入'),undefined)
})
