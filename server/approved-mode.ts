import { planText, type Blueprint } from '../shared/intent.ts'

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
  // Don't interpret an arbitrary free-text edit as permission to add/remove AI.
  const note=lines[0]?.match(/^请优先采纳我的反馈：(.+)$/)?.[1]
  if(lines.length===1 && note && /配色|暖色|冷色|布局|字体|字号|主题色|圆角|色调|背景色|间距/.test(note) &&
      !/ai|模型|智能|文本|手动|改为本地|生成|起草|移除|关掉|取消|不再|关闭|手写|纯本地|删除|不要|禁用|去掉|增加|加上/i.test(note))return mode
}
