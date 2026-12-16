import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import type { SourceFiles } from '../shared/contracts.ts'

const original = '市集摊位管理工作台，联动双格预约、换位和签到。目标格被占用时保留原分配和签到。'
const revision = '更正已确认的换位记录，目标两格中任一格被占用都要显示冲突，并保留原分配和签到。'
const steps = ['查看双格预约', '检查目标格', '换位并显示签到']
const clear = "booking.cells = []; booking.checked = false;"
const guard = 'if (target.some(cell => occupied.has(cell)))'
const draft = {
  html: `<main><h1>市集预约</h1><label>起始格<input type="number" id="start" value="3"></label>
<button id="move">换位</button><output id="booking"></output><p id="message"></p></main>`,
  css: 'main{max-width:38rem;margin:auto} output{display:block}',
  js: `const booking = {cells:[1,2], checked:true}
const occupied = new Set([4])
const show = () => {
  document.querySelector('#booking').textContent =
    booking.cells.join(',') + (booking.checked ? ' 已签到' : ' 未签到')
}
show()
document.querySelector('#move').onclick = () => {
  const start = document.querySelector('#start').valueAsNumber
  const target = [start, start + 1]
  ${clear}
  ${guard} {
    show()
    return
  }
  booking.cells = target
  show()
}`,
}

async function build(current: SourceFiles | null, mode: 'fix' | 'partial' | 'cosmetic') {
  const instruction = current ? revision : original
  const files = current ? { ...current, js: current.js.replace(guard + ' {',
    clear + '\n  ' + guard + " {\n    document.querySelector('#message').textContent = '冲突'") } : draft
  const issue = {
    priority: 'must', checkpoint: 1, risk: 'persistence',
    gap: '冲突判断前清空预约和签到', change: '在两格检查通过前不要更改原记录',
  }
  const edit = mode === 'cosmetic'
    ? { file: 'css' as const, find: '38rem', replace: '42rem' }
    : { file: 'js' as const, find: clear, replace: mode === 'partial' ? 'booking.checked = false;' : '' }
  const patched = { ...files, [edit.file]: files[edit.file].replace(edit.find, edit.replace) }
  const calls: string[] = []
  const reviews: {
    candidate: { files: SourceFiles }
    brief: { current: SourceFiles | null, instruction: string }
    evidence: { scenario: { assertions: number[] }, scope: string, followup?: unknown }
  }[] = []
  const repairs: { files: SourceFiles, issues: { issues: unknown[] } }[] = []
  const result = await createProduct({ kind: 'build', original, instruction, current },
    async (prompt, _schema, _effort, stage) => {
      calls.push(stage)
      if (stage === 'compose') return JSON.stringify({
        title: '市集预约', notes: '双格换位', suggestions: [], files,
        blueprint: {
          goal: instruction, steps, storage: '本页保留预约和签到', questions: [], limits: ['仅本页'],
          checks: ['冲突保留原分配和签到', '空闲时分配两格'],
          architecture: { audience: '市集参与者', modules: steps, flow: steps.join('，'),
            ai: null, recovery: '冲突后更换起始格重试' },
        },
        scenario: { name: '第二格冲突', steps: [
          { action: 'fill', selector: '#start', value: '3' },
          { action: 'click', selector: '#move', value: '' },
          { action: 'contains', selector: '#booking', value: '1,2 已签到' },
        ] },
      })
      const payload = JSON.parse(prompt.split('\n').at(-1)!)
      if (stage === 'repair') {
        repairs.push(payload)
        return JSON.stringify({ edits: [edit] })
      }
      reviews.push(payload)
      // Inspect the supplied source without executing it. Simulate a missed finding on a style-only retry.
      const js: string = payload.candidate.files.js
      const beforeCheck = js.slice(0, js.indexOf(guard))
      const unsafe = /booking\.(cells|checked) =/.test(beforeCheck)
      const missed = payload.evidence.followup && payload.candidate.files.css.includes('42rem')
      const finding = beforeCheck.includes(clear) ? issue : { ...issue, gap: '冲突时仍清除签到' }
      return JSON.stringify({ issues: unsafe && !missed ? [finding] : [] })
    }, new AbortController().signal)
  assert.deepEqual(calls, ['compose', 'review', 'repair', 'review'])
  assert.ok('files' in result)
  assert.deepEqual(reviews[0]!.candidate.files, files)
  assert.equal(reviews[0]!.evidence.followup, undefined)
  assert.deepEqual(repairs[0]!.files, files)
  assert.deepEqual(repairs[0]!.issues.issues, [issue])
  assert.deepEqual(reviews[1]!.candidate.files, patched)
  assert.deepEqual(reviews[1]!.evidence.followup, { before: files, blockers: [issue] })
  for (const review of reviews) {
    assert.deepEqual(review.brief.current, current)
    assert.equal(review.brief.instruction, instruction)
    assert.deepEqual(review.evidence.scenario.assertions, [3])
    assert.match(review.evidence.scope, /仅静态线索/)
  }
  assert.deepEqual(result.files, mode === 'fix' ? patched : files)
  return result
}

test('首版修复后继续追改，复审使用本轮候选并保留新增冲突提示', async () => {
  const first = await build(null, 'fix')
  const next = await build(first.files, 'fix')
  assert.ok(next.files.js.includes(guard))
  assert.match(next.files.js, /textContent = '冲突'/)
  assert.doesNotMatch(next.files.js, /booking.checked = false|booking.cells = \[\]/)
})

test('只保留原格仍丢失签到，复审拒绝部分修补', async () => {
  const first = await build(null, 'fix')
  const result = await build(first.files, 'partial')
  assert.match(result.notes, /自动修改未采用.*人工验收/)
})

test('复审漏报时样式变化不足以证明换位逻辑已修复', async () => {
  const result = await build(null, 'cosmetic')
  assert.match(result.notes, /自动修改未采用.*人工验收/)
})
