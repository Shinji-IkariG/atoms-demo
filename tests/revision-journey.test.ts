import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import type { Scenario } from '../shared/checks.ts'
import type { SourceFiles } from '../shared/contracts.ts'

function trial(selectors: string[], value: string): Scenario {
  return { name: value, steps: [
    ...selectors.map(selector => ({ action: 'click' as const, selector, value: '' })),
    { action: 'contains', selector: '#result', value },
  ] }
}

function app(buttons: string, handlers: string): SourceFiles {
  return {
    html: `<main>${buttons}<output id="result" aria-live="polite"></output></main>`,
    css: 'main { padding: 1rem }',
    js: `const byId = id => document.getElementById(id)
const show = value => { byId('result').textContent = value }
${handlers}`,
  }
}

function design(goal: string, checks: string[]) {
  return {
    goal, checks, steps: checks, storage: '仅本次会话', limits: [], questions: [],
    architecture: { audience: '操作员', modules: checks, flow: goal, ai: null, recovery: '重新操作' },
  }
}

async function revise(input: {
  title: string, original: string, instruction: string, current: SourceFiles, files: SourceFiles,
  previousScenario: Scenario, scenario: Scenario, gap: string, change: string,
  edits: { file: 'html' | 'js', find: string, replace: string }[],
}, unresolved = false) {
  const { title, original, instruction, current, files, previousScenario, scenario, gap, change, edits } = input
  const previousBlueprint = design(original, [previousScenario.name])
  const brief = { kind: 'build' as const, original, instruction, current, previousScenario, previousBlueprint }
  const blueprint = design(original + instruction, [previousScenario.name, scenario.name])
  const candidate = { title, notes: instruction, blueprint, files, scenario, suggestions: [] }
  const blocker = { priority: 'must', risk: 'outcome', checkpoint: 0, gap, change }
  const replies = [candidate, { issues: [blocker] }, { edits }, { issues: unresolved ? [blocker] : [] }]
  const phases: string[] = []
  const reviews: string[] = []
  const result = await createProduct(brief, async (prompt, _, __, phase) => {
    phases.push(phase)
    if (phase === 'review') reviews.push(prompt)
    return JSON.stringify(replies.shift())
  }, new AbortController().signal)

  assert.deepEqual(phases, ['compose', 'review', 'repair', 'review'])
  assert.ok('files' in result)
  const repaired = { ...files }
  for (const { file, find, replace } of edits) repaired[file] = repaired[file].replace(find, replace)
  for (const [index, prompt] of reviews.entries()) {
    const payload = JSON.parse(prompt.split('\n').at(-1)!)
    assert.deepEqual(payload.brief, brief)
    assert.deepEqual(payload.candidate.scenario, scenario)
    assert.deepEqual(payload.candidate.files, index ? repaired : files)
    if (index) assert.deepEqual(payload.evidence.followup, { before: files, blockers: [blocker] })
  }
  assert.deepEqual(result.scenario, scenario)
  assert.deepEqual(result.files, unresolved ? files : repaired)
  if (unresolved) assert.match(result.notes, /自动修改未采用/)
}

test('借阅台追改首稿遗漏归还入口，复审确认恢复归还并保留借出防重', async () => {
  const borrow = '<button id="borrow">借出</button>'
  const back = '<button id="back">归还</button>'
  const start = "let loans = 0; byId('borrow').onclick = () => show('借出' + (++loans))"
  const finish = "byId('back').onclick = () => { loans = 0; show('已归还') }"
  await revise({
    title: '借阅台', original: '单册图书可借出和归还。', instruction: '重复点击借出只计一次',
    current: app(borrow + back, start + '\n' + finish),
    files: app(borrow, start.replace('++loans', 'loans = 1')),
    previousScenario: trial(['#borrow', '#back'], '已归还'), scenario: trial(['#borrow', '#borrow'], '借出1'),
    gap: '借出后没有归还入口', change: '恢复归还按钮并清零借出数',
    edits: [
      { file: 'html', find: '<output', replace: back + '<output' },
      { file: 'js', find: 'let loans = 0;', replace: 'let loans = 0;\n' + finish + ';' },
    ],
  })
})

test('库存盘点改名且更换选择器，修复合计后保留等价的盘点操作', async () => {
  const count = "let stock = 8; byId('count').onclick = () => show('现存' + stock)"
  const renamed = count.replace('count', 'audit')
  await revise({
    title: '库存盘点', original: '盘点时查看库存。', instruction: '盘点改称核查，新增更正库存至五件并重新计算合计',
    current: app('<button id="count">盘点</button>', count),
    files: app('<button id="audit">核查</button><button id="fix">更正</button>',
      renamed + "\nbyId('fix').onclick = () => { stock = 5; show('合计' + 8) }"),
    previousScenario: trial(['#count'], '现存8'), scenario: trial(['#fix'], '合计5'),
    gap: '更正后仍显示八件', change: '按当前库存显示合计',
    edits: [{ file: 'js', find: "'合计' + 8", replace: "'合计' + stock" }],
  })
})

test('订座新增取消动作，复审仍阻断时保留追改首稿和新验收步骤', async () => {
  const reserve = '<button id="reserve">订座</button>'
  const book = "let free = 1; byId('reserve').onclick = () => { free = 0; show('已预订') }"
  await revise({
    title: '单席预约', original: '预订一个座位。', instruction: '新增取消预约并恢复剩余座位',
    current: app(reserve, book),
    files: app(reserve + '<button id="cancel">取消</button>',
      book + "\nbyId('cancel').onclick = () => show('剩余' + free)"),
    previousScenario: trial(['#reserve'], '已预订'), scenario: trial(['#reserve', '#cancel'], '剩余1'),
    gap: '取消后没有恢复可用座位', change: '恢复座位并显示余量',
    edits: [{ file: 'js', find: "'剩余' + free", replace: "'剩余' + (free + 1)" }],
  }, true)
})
