import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { readGeneration } from '../server/provider.ts'
import { createRunner } from '../server/runner.ts'
import type { StartJob } from '../shared/contracts.ts'
import { isProposal, planText } from '../shared/intent.ts'
import { reviewCases } from './fixtures/product-reviews.ts'
import { isolated } from './support/db.ts'

const candidate = reviewCases[0]!.candidate
const instruction = '必须真实向远端系统提交申请。'
const local = '仅在本地准备申请，手工提交。'
const blueprint = {...candidate.blueprint!,goal:instruction,limits:['无法向远端系统提交申请']}
const proposal = {title:'申请管理',notes:'申请流程',blueprint}

test('规划时发现冲突，保留目标并在批准前提供选择',async()=>{
  const result = await createProduct({kind:'plan',original:instruction,instruction,current:null},
    async()=>JSON.stringify({...proposal,shape:'focused'}),new AbortController().signal)
  assert.ok(!('clarify' in result))
  assert.equal(result.blueprint?.goal,instruction)
  assert.ok(result.blueprint?.questions.length)
  for (const choice of result.blueprint.questions[0]!.choices) {
    const plan = planText(result.blueprint)+'\n'+result.blueprint.questions[0]!.question+'：'+choice
    const built = await createProduct({kind:'build',original:instruction,instruction,current:null,plan},
      async(_p,_s,_e,phase)=>JSON.stringify(phase==='review'?{issues:[]}:{...candidate,blueprint}),
      new AbortController().signal)
    assert.ok('files' in built)
  }
})

test('批准后才发现冲突，保留版本并通过新方案恢复',async t=>{
  const {store,drop} = await isolated()
  const owner='test', id=randomUUID(), baseId=randomUUID()
  const runner=createRunner(store,{
    mode:'service',ready:async()=>true,
    async generate(brief,signal,started) {
      const result=await createProduct(brief,async(_p,_s,_e,phase)=>{
        if (brief.kind==='plan') return JSON.stringify({...proposal,shape:'focused',
          blueprint:{...blueprint,goal:brief.instruction,limits:[]}})
        if (phase==='review') return JSON.stringify({issues:[]})
        return JSON.stringify({...candidate,blueprint:{...blueprint,goal:local}})
      },signal)
      async function* stream() { yield JSON.stringify({type:'result',result})+'\n' }
      return readGeneration(stream(),brief,started)
    },
  })
  t.after(async()=>{ await runner.close(); await drop() })
  await store.create(owner,{id,prompt:instruction})
  await store.submit(owner,id,{id:baseId,kind:'build',instruction,baseId:null})
  await store.finish(owner,id,baseId,{status:'complete',result:{
    title:'草稿',notes:'初版',files:{html:'<main>草稿</main>',css:'',js:''},
  }})
  async function run(request:StartJob) {
    await runner.start(owner,id,request)
    for (let i=0;i<200;i++) {
      const job=await store.job(owner,id,request.id)
      if (job.status!=='running') return job
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    assert.fail('job did not settle')
  }
  async function approve(instruction:string) {
    const proposal=await run({id:randomUUID(),kind:'plan',instruction,baseId})
    assert.ok(isProposal(proposal) && proposal.blueprint)
    return run({id:randomUUID(),kind:'build',instruction,baseId,
      proposalId:proposal.id,plan:planText(proposal.blueprint)})
  }
  const failed=await approve(instruction)
  assert.equal(failed.status,'failed')
  assert.match(failed.notes!,/重新拟定方案.*手工执行/)
  assert.equal(isProposal(failed),false)
  assert.ok(failed.plan?.includes(instruction))
  assert.equal((await store.workspace(owner,id)).project.activeId,baseId)
  const recovered=await approve(local)
  assert.equal(recovered.status,'complete',recovered.notes ?? '')
  assert.equal((await store.workspace(owner,id)).project.activeId,recovered.id)
})

test('验收复述和无关的本地保存不能解除已批准的执行要求',async()=>{
  const plan=planText({...blueprint,checks:['向远端系统提交申请','草稿允许本地保存']})
  const result=await createProduct({kind:'build',original:instruction,instruction,plan,current:null},
    async()=>JSON.stringify(candidate),new AbortController().signal)
  assert.ok('clarify' in result)
  assert.deepEqual(result.blueprint.limits.slice(0,1),blueprint.limits)
})
