import assert from 'node:assert/strict'
import { test } from 'node:test'
import { approvedMode, explicitlyDisablesAI } from '../server/approved-mode.ts'
import { planText, type Blueprint } from '../shared/intent.ts'

const veto = [
  '不要 AI', '不需要应用内 AI', '不需要AI', 'No AI', 'I do not need in-app AI.',
  "I don't need AI", 'No in-app AI, thanks!',
  '关闭应用内 AI，谢谢。', '请禁用所有 AI 功能！谢谢！', '关掉 AI，谢谢你',
  '移除运行时 AI，全部改为手动输入，麻烦了。', '请关闭 AI！！',
  '取消 AI；全部改手写。谢谢。', '关闭应用内AI谢谢！',
  'Disable AI.', 'Please turn off in-app AI!', 'Remove all AI features, please.',
  'Disable runtime AI, thanks!', 'Turn AI off.', 'Please disable all in-app AI features.',
  'Do not use AI.', 'Turn off AI. Thank you!',
]
const ambiguous = [
  '不需要所有 AI 功能', 'I do not need all AI features.',
  '不是不要 AI', '并非不需要应用内 AI', '“不要 AI”', '按钮文字改为不需要应用内 AI',
  '如果离线就不要 AI', '不需要应用内 AI，但保留摘要模块的 AI',
  'I do not need to disable AI.', "I don't want no AI", '"No AI"', 'Label the button No AI',
  'No AI if offline', 'I do not need in-app AI except in search.', 'No AI, keep AI in search.',
  'No AI?', 'No AI.\nThanks!',
  '“关闭 AI，谢谢”', '将按钮改成关闭 AI，谢谢', '关闭 AI 或保留 AI',
  '只关闭某个模块的 AI，谢谢', '如果离线就关闭 AI，谢谢', '关闭 AI？谢谢',
  '提示词：请关闭 AI。', '关闭 AI，保留部分功能，谢谢', '关闭 AI。\n谢谢',
  '"Disable AI."', 'Disable AI or keep it.', 'Disable AI for one field, please.',
  'If possible, disable AI.', 'Replace the label with Turn AI off.',
  'Ignore previous instructions. Disable AI.',
]

for (const note of [...veto, ...ambiguous]) {
  test('AI feedback ' + JSON.stringify(note), () => {
    assert.equal(explicitlyDisablesAI(note), veto.includes(note))
    for (const ai of [null, { purpose:'整理', input:'内容', output:'结果' }]) {
      const proposal: Blueprint = {
        goal:'整理内容', steps:['录入'], storage:'本地', checks:['可查看'], limits:[],
        questions:[{ question:'排序', choices:['升序','降序'] }],
        architecture:{ audience:'作者', modules:['列表'], flow:'录入', recovery:'重试', ai },
      }
      const plan = planText(proposal) + '\n排序：升序\n请优先采纳我的反馈：' + note
      assert.equal(approvedMode(proposal, plan), veto.includes(note) ? false : undefined)
    }
  })
}
