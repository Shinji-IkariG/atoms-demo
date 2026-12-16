import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief } from '../shared/contracts.ts'
import { manualOnlyNote } from '../shared/manual-only.ts'
import { compileStudio } from '../bridge/studio/compile.ts'
import { chooseStudio, type Selection } from '../bridge/studio/selection.ts'

const base: Selection = {
  topicsDesk: true,
  studio: {
    title: '品牌编辑室', subtitle: '从选题到排期', entity: '品牌', focus: '多体裁稿件',
    topics: ['常见问题'], channels: ['月刊'], accent: '#325643',
    calendar: true, insights: true, ai: true,
    formats: [
      { id: 'article', label: '文章', hint: '注明来源', instruction: '写出正文' },
      { id: 'script', label: '脚本', hint: '注明时长', instruction: '分段撰写' },
    ],
  },
}
const plan = 'GEO 内容工作台，选题库、文章和脚本编辑、排期、提及率观察。启用 AI 起草。'
const initial: AgentBrief = { kind: 'build', current: null, original: plan, instruction: plan, plan }

test('末行限制覆盖新建方案与现版配置中的 AI，保留其他配置且无需修复', async () => {
  for (const previous of [undefined, base]) {
    const brief = { ...initial, current: previous ? compileStudio(base.studio, true) : null,
      plan: plan + '\n' + manualOnlyNote }
    const stages: string[] = []
    const result = await chooseStudio(brief, async (_, __, ___, stage) => {
      stages.push(stage)
      return JSON.stringify(base)
    }, previous)
    assert.deepEqual(stages, ['design'])
    assert.deepEqual(result, { ...base, studio: { ...base.studio, ai: false } })
    assert.equal(base.studio.ai, true)
  }
})

test('题干、标题、引用、部分条件及隐藏字符不触发强制覆盖', async () => {
  for (const line of ['', '标题：' + manualOnlyNote, '“' + manualOnlyNote + '”',
    manualOnlyNote.split('。')[0], manualOnlyNote + '\u200b', manualOnlyNote + '\n启用 AI 起草。']) {
    const brief = { ...initial, instruction: plan + '\n' + manualOnlyNote, plan: plan + '\n' + line }
    const result = await chooseStudio(brief, async () => JSON.stringify(base))
    // Ordinary manual language may still reject the proposal via coverage checks.
    assert.notEqual(result?.studio.ai, false, line)
    if (!line) assert.deepEqual(result, base)
  }
})

test('追改仍检查已有功能，修复排期时继续执行末行限制', async () => {
  const instruction = '标题改为月刊编辑室'
  const brief = { ...initial, current: compileStudio(base.studio, true), instruction,
    plan: instruction + '\n' + manualOnlyNote }
  const studio = { ...base.studio, title: '月刊编辑室' }
  const result = await chooseStudio(brief, async (_, __, ___, stage) =>
    JSON.stringify({ ...base, studio: { ...studio, calendar: stage === 'repair' } }), base)
  assert.deepEqual(result, { ...base, studio: { ...studio, ai: false } })
})
