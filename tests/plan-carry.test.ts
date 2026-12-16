import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { approvedMode } from '../server/approved-mode.ts'
import { agentBuild, type AgentBrief } from '../shared/contracts.ts'
import { planText } from '../shared/intent.ts'
import { feedbackLabel } from '../web/src/revision.ts'

const previousBlueprint = {
  goal: '按项目管理待办', steps: ['填写标题'], storage: '本地保存标题',
  checks: ['重新打开显示标题'], questions: [], limits: ['无法同步到 Calendar'],
  architecture: {
    audience: '个人', modules: ['待办'], flow: '填写后保存', recovery: '保留输入', ai: null,
  },
}
const brief: AgentBrief = {
  kind: 'build', original: '用 AI 起草项目待办', instruction: '给待办增加 deadline',
  previousBlueprint,
  current: {
    html: '<main><input id="title"><button id="save">保存</button></main>',
    css: 'main { display: grid }' + ' '.repeat(28000),
    js: `const title = document.querySelector('#title')
title.value = appStore.get('title', '')
document.querySelector('#save').onclick = () => appStore.set('title', title.value)`,
  },
}
const draft = {
  title: '项目待办', notes: '增加截止日期', scenario: null,
  blueprint: { ...previousBlueprint, limits: [], steps: ['填写标题和截止日期'] },
  patch: { edits: [{ file: 'html', find: '</main>', replace: '<input id="due" type="date"></main>' }] },
}

test('已有待办追改时，编辑后的条件和第一人称反馈完整传到增量编码与修复', async () => {
  const plan = [
    planText(previousBlueprint).replace('填写标题', '我只手写标题，缺少 deadline 时不提醒'),
    feedbackLabel + '我只要本地待办，禁用 AI',
  ].join('\n')
  const prompts = new Map<string, string>()
  const broken = 'const due = ;'
  const fixed = "const due = document.querySelector('#due')"
  const result = await createProduct({ ...brief, plan }, async (prompt, _schema, _effort, phase) => {
    prompts.set(phase, prompt)
    if (phase === 'compose') return JSON.stringify({ ...draft, patch: { edits: [
      ...draft.patch.edits, { file: 'js', find: 'const title', replace: broken + '\nconst title' },
    ] } })
    if (phase === 'repair') return JSON.stringify({ edits: [{ file: 'js', find: broken, replace: fixed }] })
    return '{"issues":[]}'
  }, new AbortController().signal)

  assert.deepEqual([...prompts.keys()], ['compose', 'repair', 'review'])
  const compose = JSON.parse(prompts.get('compose')!.split('\n').at(-1)!)
  const repair = JSON.parse(prompts.get('repair')!.split('\n').at(-1)!)
  assert.equal(compose.approvedPlan, plan)
  assert.equal(repair.plan, plan)
  assert.deepEqual(compose.previousBlueprint, previousBlueprint)
  assert.deepEqual(repair.previousBlueprint, previousBlueprint)
  assert.deepEqual(compose.previousFiles, brief.current)
  assert.ok(repair.files.js.includes(broken))
  assert.ok(agentBuild.parse(result).files.js.includes(fixed))
})

test('候选方案遗漏限制时，已批准的 Calendar 同步要求仍须重新确认', async () => {
  const plan = planText(previousBlueprint) + '\n' + feedbackLabel + '我必须真实同步到 Calendar'
  const result = await createProduct({ ...brief, plan }, async () => JSON.stringify(draft), new AbortController().signal)
  assert.ok('clarify' in result && result.clarify)
  assert.deepEqual(result.blueprint?.limits, previousBlueprint.limits)
  assert.equal(result.blueprint?.questions.length, 1)
})

test('缺少待办排序答案时不绑定 AI 模式，补齐后明确禁用覆盖原方案', () => {
  const proposal = {
    ...previousBlueprint, questions: [{ question: '待办排序', choices: ['按日期', '按标题'] }],
    architecture: { ...previousBlueprint.architecture, ai: { purpose: '起草标题', input: '描述', output: '标题' } },
  }
  const base = planText(proposal)
  const answered = base + '\n待办排序：按日期'
  const veto = '\n' + feedbackLabel + '禁用 AI，全部手写'
  assert.equal(approvedMode(proposal, base + veto), undefined)
  assert.equal(approvedMode(proposal, answered), true)
  assert.equal(approvedMode(proposal, answered + veto), false)
})
