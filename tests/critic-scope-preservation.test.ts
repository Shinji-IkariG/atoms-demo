import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { agentBrief } from '../shared/contracts.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const seed = reviewCases[3]!.candidate
const original = '交班簿支持追加、查阅和导出'
const disabled = '<button id="export" disabled>导出</button>'
// Large incremental edits go through review even for a palette change.
const current = {
  ...seed.files,
  html: seed.files.html + disabled,
  css: seed.files.css + '/*' + 'x'.repeat(28_001) + '*/',
}
const previousBlueprint = { ...seed.blueprint!, goal: original, checks: ['导出记录'] }
const blocker = {
  priority:'must', checkpoint:0, risk:'outcome',
  gap:'修改后导出按钮被启用', change:'恢复禁用并检查按钮状态',
}
const regression = { ...blocker, gap:'加载后脚本重新启用导出' }

for (const [label, scope, edit] of [
  ['取消能力', '取消导出，保留追加和查阅', {file:'html',find:disabled,replace:''}],
  ['配色', '只改配色为深蓝', {file:'css',find:'main{',replace:'main{color:navy;'}],
  ['局部迁移', '只把查阅列表迁入独立区域，导出保持禁用',
    {file:'html',find:'<ol hidden id="history"></ol>',replace:'<section><ol hidden id="history"></ol></section>'}],
] as const) {
  for (const planned of [true,false]) {
    for (const failed of [true,false]) {
      test(`${label} / ${planned?'批准方案':'直接反馈'} / ${failed?'拒绝越界修复':'通过初审'}`,async()=>{
        const brief = agentBrief.parse({
          kind:'build', original, current, previousBlueprint,
          ...(planned ? {instruction:'按确认方案修改',plan:scope} : {instruction:scope}),
        })
        const edits:object[] = [edit]
        if (failed) edits.push(label==='取消能力'
          ? {file:'html',find:'</main>',replace:'<button id="export">导出</button></main>'}
          : {file:'html',find:disabled,replace:'<button id="export">导出</button>'})
        const replies = [
          {...seed,patch:{edits}}, {issues:failed?[blocker]:[]},
          {edits:[
            {file:'html',find:'<button id="export">导出</button>',replace:disabled},
            {file:'js',find:"el('write').onclick",replace:"el('export').disabled = false; el('write').onclick"},
          ]}, {issues:[regression]},
        ]
        const calls:{phase:string,prompt:string}[] = []
        const result = await createProduct(brief,async(prompt,_schema,_effort,phase)=>{
          calls.push({phase,prompt})
          return JSON.stringify(replies.shift())
        },new AbortController().signal)
        assert.deepEqual(calls.map(c=>c.phase),failed?['compose','review','repair','review']:['compose','review'])
        assert.ok('files' in result)
        const reviews = calls.filter(c=>c.phase==='review').map(({prompt})=>{
          const rules = prompt.slice(0,prompt.lastIndexOf('\n'))
          assert.match(rules,/brief.plan as the final approved scope/)
          assert.match(rules,/Otherwise use brief.instruction/)
          assert.match(rules,/disabled states.*unauthorized reactivation.*excluded capabilities/)
          assert.ok(!rules.includes(scope) && !rules.includes(blocker.change))
          const data = JSON.parse(prompt.slice(rules.length))
          assert.deepEqual(data.brief,brief)
          return data
        })
        const first = reviews[0]
        assert.deepEqual(result.files,first.candidate.files)
        assert.equal(first.evidence.followup,undefined)
        if (!failed) {
          assert.equal(result.files.html.includes(disabled),label!=='取消能力')
          assert.equal(result.files[edit.file],current[edit.file].replace(edit.find,edit.replace))
          return
        }
        const repair = JSON.parse(calls[2]!.prompt.split('\n').at(-1)!)
        assert.equal(repair.plan ?? repair.instruction,scope)
        assert.deepEqual(repair.issues.issues,[blocker])
        assert.deepEqual(reviews[1].evidence.followup,{before:first.candidate.files,blockers:[blocker]})
        assert.match(reviews[1].candidate.files.js,/disabled = false/)
        assert.match(result.notes,/自动修改未采用/)
      })
    }
  }
}
