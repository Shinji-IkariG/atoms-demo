import type { AgentBrief } from '../shared/contracts.ts'
import type { Blueprint } from '../shared/intent.ts'
import { dropsRequirement } from './plan-reflection.ts'
import { dropsCollectionRequirement } from './collection-coverage.ts'
import { featureCoverage } from './feature-coverage.ts'
import { resolvedScope } from './resolved-scope.ts'
import { approvedWork } from './studio/coverage.ts'

type Proposal = Blueprint | null | undefined
const empty: Blueprint = { goal: '', steps: [], storage: '', checks: [], limits: [], questions: [] }

// The current instruction is also the editable replan body. Never recover
// removed requirements from original, a previous blueprint or a question.
function request(brief: AgentBrief) {
  const instruction = approvedWork(brief)
    .replace(/^请(?:基于|按).*重新拟定.*$|^仅以以下范围为准.*$|^仍待确认.*$/gm, '')
  const input = { ...brief, instruction, plan: undefined }
  const { text, focused } = resolvedScope(input)
  // Use only positive terms that survived both the selected answers and later
  // exclusions. Compare the same bounded sample before and after a review.
  const terms = featureCoverage(input, empty).reviewTerms.filter(word => text.includes(word))
  return { input, terms, focused, text }
}

// A mismatch warrants another look, not enabling AI or deciding an open choice.
function writingMode(text: string) {
  let mode: boolean | undefined
  for (const part of text.split(/[\n,。;!.]/)) {
    // Cancelling a particular run and keeping a manual publication step do
    // not disable writing assistance for the project.
    if (/取消(?:一次|本次)?\s*ai.{0,12}(?:后|时|请求)/.test(part)) continue
    const disabled = /(?:不要|不用|不使用|不调用|取消|去掉|禁用|关闭|移除|无需|不需要|禁止)\s*(?:应用内\s*)?(?:ai|模型)|(?:改为|改成|仅|只|全程|全部|纯)(?:用)?(?:手工(?=$|撰写|编辑|写|创作|起草)|手写|手动撰写|本地逻辑)/
    const disabledEnglish = /\b(?:(?:(?:no|without|disable|remove|turn off) |(?:never|do not|don't|don’t) (?:use |let |allow )?)(?:in-app )?ai|ai (?:is )?(?:disabled|forbidden|not allowed)|manual (?:writing|drafting) only|(?:write|draft) (?:only )?by hand)\b/
    if (disabled.test(part) || disabledEnglish.test(part)) {
      mode = false
      continue
    }
    // Building the software with AI does not request a runtime writer.
    const runtime = part
      .replace(/(?:ai|模型)\s*(?:帮我|来)?\s*(?:做|开发|搭建|编写|生成|写)\s*(?:一?个)?(?:(?!介绍|关于|描述|用于)[^,]){0,14}?(?:应用|网站|软件|工具|代码|小程序|app)(?!(?:的)?(?:介绍|说明|推广)?(?:文章|文案|稿件))/g, ' ')
      .replace(/\bai\s+(?:to )?(?:(?:builds?|develops?)\b|(?:creates?|generates?|writes?)\b(?:(?!\b(?:about|for|on|using|in)\b).){0,35}?\b(?:app|application|website|code|tool)\b)/g, ' ')
    if (runtime !== part) mode ??= false
    const chinese = /应用内\s*ai\s*用途|(?:ai|模型)\s*(?:辅助|来|帮我|自动)?\s*(?:(?:根据|依据|基于)[^,]{1,24}?)?(?:起草|草拟|写|撰写|生成|改写|润色|翻译|(?:抽取|提取|总结)(?!\s*[”"」]?\s*(?:字段|列名|标签)))/
    const english = /\bai\s+(?:to\s+)?(?:drafts?|writes?|rewrites?|polish(?:es)?|translates?|summari[sz]es?|extracts?|generates?\s+(?:the |an? )?(?:(?:business |blog )?(?:articles?|posts?)|text|copy|summaries|captions?|descriptions?))\b/
    if (chinese.test(runtime) || english.test(runtime)) mode = true
  }
  return mode
}

export function designFidelity(brief: AgentBrief, draft: Proposal, complex: boolean) {
  if (brief.plan || brief.current || brief.selection || !draft?.architecture) return
  const { input, terms, focused, text } = request(brief)
  const writing = writingMode(input.instruction)
  const mode = writing && !/ai|模型/.test(text) ? undefined : writing
  const mismatch = (b: Blueprint) => mode !== undefined && !!b.architecture?.ai !== mode
  function missing(b: Blueprint) {
    // Echoing the goal alone does not describe how to achieve it.
    const gaps = new Set(featureCoverage(input, { ...b, goal: '' }).reviewTerms)
    return terms.filter(term => gaps.has(term))
  }
  const before = missing(draft)
  // Sparse wording and isolated synonyms are weak evidence. Require substantial
  // divergence on a connected product, or a direct runtime capability conflict.
  const unrelated = before.length >= 4 && before.length >= terms.length * 0.8
  // A list can lose several entire items while the rest of the brief still matches.
  const missingItems = input.instruction.split(/[,。;!\n]/).some(clause => {
    if (!clause.includes('、')) return false
    const items = clause.split(/、|以及|和|与/).map(item => terms.filter(t => item.includes(t))).filter(item => item.length)
    const absent = items.filter(item => item.every(t => before.includes(t)))
    return items.length >= 3 && absent.length >= 2 && absent.length * 3 >= items.length
  })
  const incomplete = (b: Blueprint) => dropsRequirement(input.instruction, text, b)
    || dropsCollectionRequirement(input.instruction, text, b)
  return {
    review: !draft.questions.length && !focused &&
      (mismatch(draft) || (complex && (unrelated || missingItems || incomplete(draft)))),
    retainDraft(next: Proposal) {
      // Never silence a new blocker. The caller separately protects old questions.
      if (!next?.architecture || next.questions.length > draft.questions.length) return false
      if (mismatch(draft) !== mismatch(next)) return mismatch(next)
      if (complex && !focused && !incomplete(draft) && incomplete(next)) return true
      const after = missing(next)
      const lost = after.filter(term => !before.includes(term))
      const covered = terms.length - before.length
      return lost.length >= 3 && lost.length * 2 >= covered && after.length - before.length >= 3
    },
  }
}
