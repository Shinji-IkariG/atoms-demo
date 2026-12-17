import type { Provider } from '../shared/contracts.ts'
import { ApiError } from './problem.ts'
import { planText, type Blueprint } from '../shared/intent.ts'

// Match the entire feedback, including an optional manual replacement.
// A quoted, conditional or feature-specific instruction must stay unbound.
export function explicitlyDisablesAI(note: string): boolean {
  if (/[\r\n\u2028\u2029]/.test(note.trim())) return false
  const sentence = note.trim().replace(/(?:[。.]|[!！]+)$/, '').trimEnd()
  // Consume only a final courtesy phrase. Keep every substantive clause.
  const request = sentence.replace(/(?:[，,；;。.!！]\s*)?(?:谢谢你?|麻烦了|辛苦了|\b(?:please|thanks|thank you))$/i, '').trimEnd()
  const english = request.replace(/^please[,，]?\s+/i, '')
  if (/^turn\s+ai\s+off$/i.test(english)) return true
  if (/^(?:no|i\s+(?:do\s+not|don['’]t)\s+need)\s+(?:(?:in[- ]app|runtime)\s+)?ai(?:\s+(?:features|capabilities))?$/i.test(english)) return true
  const target = english.match(/^(?:disable|remove|turn\s+off|do\s+not\s+use|don['’]t\s+use)\s+(.+)$/i)?.[1]
  if (target && /^(?:all\s+)?(?:(?:in[- ]app|runtime)\s+)?ai(?:\s+(?:features|capabilities))?$/i.test(target)) return true

  const parts = request.split(/[，,；;。]/)
  const action = parts[0]?.trim() ?? ''
  const noNeed = /^请?不需要\s*(?:(?:应用内|运行时)\s*)?AI(?:\s*(?:功能|能力))?$/i.test(action)
  if (!noNeed && !/^请?(?:取消|关闭|关掉|禁用|去掉|移除|不用|不要(?:使用|启用)?|不再使用)\s*(?:(?:所有|全部)\s*)?(?:(?:应用内|运行时)\s*)?AI(?:\s*(?:功能|能力))?$/i.test(action)) return false
  if (parts.length === 1) return true
  return parts.length === 2 &&
    /^(?:全部|全都|一律|仅|只)?(?:改为|改成|改用|改)?(?:手写|手工|手动)(?:录入|输入|填写|撰写|编辑)?$/.test(parts[1]!.trim())
}

// Bind a known plan across choices that do not concern the AI capability. A
// rewritten plan, a custom answer, or substantive feedback is a new decision.
// This is a consistency check only. Runtime sends always require fresh consent.
export function approvedMode(proposal:Blueprint, approved?:string):boolean|undefined {
  if (!approved || !proposal.architecture) return
  const base=planText(proposal)
  if(approved!==base && !approved.startsWith(base+'\n'))return
  const mode=proposal.architecture.ai!==null
  if(approved===base)return proposal.questions.length?undefined:mode
  const lines=approved.slice(base.length+1).split('\n')
  for(const item of proposal.questions){
    const line=lines.shift()
    if (!line || !item.choices.some(choice=>line===item.question+'：'+choice))return
    if (/ai|智能|生成文案|模型|自动撰写|文本生成|手写|手工撰写|手工创作|本地模板/i.test(line))return
  }
  if(!lines.length)return mode
  // Feedback can veto AI, never grant it.
  const note=lines[0]?.match(/^请优先采纳我的反馈：(.+)$/)?.[1]
  if(lines.length===1 && note && explicitlyDisablesAI(note))return false
  if(lines.length===1 && note && /配色|暖色|冷色|布局|字体|字号|主题色|圆角|色调|背景色|间距/.test(note) &&
      !/ai|模型|智能|文本|手工|手动|改为本地|生成|起草|移除|关掉|取消|不再|关闭|手写|纯本地|删除|不要|禁用|去掉|增加|加上/i.test(note))return mode
}

export function checkRuntimeAI(mode: Provider | undefined, requiresAI: boolean | undefined) {
  if (mode === 'service' && requiresAI === true) {
    throw new ApiError(403, 'AI_DISABLED', '服务模式不支持应用内 AI。请手动修改方案，改用本地逻辑，或重新拟定方案。')
  }
}
