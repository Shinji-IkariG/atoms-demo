import assert from 'node:assert/strict'
import test from 'node:test'
import { designProduct } from '../bridge/product-design.ts'

const cases = [
  ['自动发布到社交平台', '手动排期', 'manual schedules'],
  ['同步实时气温', '手填数据', 'live data'],
  ['抓取网页内容', '粘贴文本', 'scraping'],
  ['生成视频文件', '文字分镜', 'storyboards'],
  ['第三方登录', '本地档案', 'third-party login'],
] as const

for (const [original, substitute, term] of cases) {
  test('规划复核区分待确认与已接受的' + substitute, async () => {
    for (const accepted of [false, true]) {
      const instruction = accepted ? '同意改用' + substitute : original
      const phases: string[] = []
      const result = await designProduct({ kind: 'plan', original, instruction, current: null },
        async (prompt, _schema, _effort, phase) => {
          phases.push(phase)
          const draft = { title: '工具', notes: '方案', blueprint: {
            goal: original, storage: '本地', steps: ['模拟完成'], checks: ['显示成功'],
            limits: [], questions: [], architecture: { audience: '个人', modules: ['操作'],
              flow: '点击完成', recovery: '重试', ai: null },
          } }
          if (phase === 'discovery') return JSON.stringify({ ...draft, shape: 'platform' })
          const lines = prompt.split('\n')
          const payload = JSON.parse(lines.pop()!)
          assert.equal(payload.brief.instruction, instruction)
          assert.equal(payload.draft.blueprint.steps[0], '模拟完成')
          const rules = lines.join('\n')
          assert.ok(rules.includes(term), term)
          assert.match(rules, /Never claim external success.*checks/)
          assert.match(rules, /explicit consent.*accepted substitutes without asking again/)
          const questions = accepted ? [] : [{ question: '是否改用' + substitute + '？', choices: [substitute, '去掉此项'] }]
          return JSON.stringify({ ...draft, blueprint: { ...draft.blueprint, questions, limits: ['仅限本地'] } })
        })
      assert.deepEqual(phases, ['discovery', 'design'])
      assert.equal(result.blueprint?.questions.length, accepted ? 0 : 1)
      assert.deepEqual(result.blueprint?.limits, ['仅限本地'])
    }
  })
}

test('文案、视频脚本和应用内 AI 文本不需要外部服务替代', async () => {
  const instruction = '编辑登录页文案，用应用内 AI 起草视频脚本'
  let reviewed = false
  await designProduct({ kind: 'plan', original: instruction, instruction, current: null },
    async (prompt, _schema, _effort, phase) => {
      if (phase === 'design') {
        reviewed = true
        assert.match(prompt, /Copy, scripts and window.appAI text need no substitute/)
        assert.match(prompt, /host confirmation for each request/)
      }
      return JSON.stringify({ title: '文案', notes: '核对', ...(phase === 'discovery' ? { shape: 'platform' } : {}),
        blueprint: { goal: '写作', steps: ['编辑'], storage: '本地', checks: ['可修改'], limits: [], questions: [],
          architecture: { audience: '个人', modules: ['文案'], flow: '编辑', recovery: '重试', ai: null } } })
    })
  assert.ok(reviewed)
})
