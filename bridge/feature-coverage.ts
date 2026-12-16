import type { AgentBrief } from '../shared/contracts.ts'
import type { Blueprint } from '../shared/intent.ts'

const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })
const stop = new Set(`
  请帮 帮我 需要 想要 希望 一个 一种 一款 可以 能够 支持 实现 提供 包括 包含
  多个 不同 每个 分别 以及 还有 然后 进行 处理 管理 创建 生成 添加 新增 修改 编辑
  查看 显示 展示 保存 输入 输出 选择 点击 使用 看到 完成 保留 只要 仅需 只需
  应用 工具 平台 系统 页面 网站 功能 模块 数据 用户 个人 内容 本地 逻辑 调用
  方案 反馈 优先 采纳 我的 简单 简洁 清晰 方便 通过 根据 用于 相关 其他 这些
  a an the of in on to and or for with my me i we can should need want please
  build create make add edit show view manage support app tool platform only keep
`.trim().split(/\s+/))

function terms(text: string) {
  // ICU sometimes splits both characters of an unfamiliar Chinese noun.
  const words: string[] = []
  let pending = ''
  for (const { segment, isWordLike } of segmenter.segment(text)) {
    if (isWordLike && /^\p{Script=Han}$/u.test(segment) && !'和与或及的为把将按在可要能也并再做给从到请用让有对'.includes(segment)) {
      pending += segment
      continue
    }
    if (pending) words.push(pending)
    pending = ''
    if (isWordLike && segment.length > 1) words.push(segment)
  }
  words.push(pending)
  return words.filter(word => word.length >= 2 && word.length <= 32 && /\p{L}/u.test(word) && !stop.has(word))
}

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, '')
}

function requestedTerms(text: string) {
  const requested = new Set<string>()
  const normalized = normalize(text)
    .replace(/^(?:范围\s*·|处理方式\s*·\s*仅用本地逻辑).*$/gm, '')
    // PlanCard appends the selected answer after the question and a colon.
    .replace(/^[^\n?]*\?[ \t]*:/gm, '')
    // A cancellation followed by a consequence describes a workflow event.
    .replace(/取消([^。.!?,;\n]{1,32}?)之?后(?=[^\s。.!?;])/g, ' $1 ')
    .replace(/请优先采纳我的反馈:|反馈:/g, '\n')
  const clauses = normalized.split(/[。.!！,;；\n]|(?=不要|不需要|去掉|取消|移除|暂不|改为|只保留|仅保留)/)
  for (const clause of clauses) {
    if (/^【|[?？]/.test(clause.trim())) continue
    if (/^\s*(?:只保留|仅保留|只做|仅做|only keep\b)/.test(clause)) requested.clear()
    const exclusion = /不要|不需要|去掉|取消|移除|暂不|不做|无需|不含|不再|\b(remove|without|exclude|omit)\b/
    const remove = exclusion.test(clause)
    const body = clause.replace(/^[^·]{1,12}·/, '').replace(exclusion, '').replace(/改为|只保留|只做|仅保留/g, '')
    for (const term of terms(body)) {
      if (remove) requested.delete(term)
      else requested.add(term)
    }
  }
  return requested
}

export function featureCoverage(brief: AgentBrief, candidate: Blueprint) {
  const plan = brief.plan?.trim()
  const requested = requestedTerms(plan || brief.instruction)
  const { goal, steps, storage, checks, architecture } = candidate
  // Limits and unanswered choices can mention work that was explicitly excluded.
  const fields = [goal, ...steps, storage, ...checks]
  if (architecture) {
    const { audience, modules, flow, recovery, ai } = architecture
    fields.push(audience, ...modules, flow, recovery)
    if (ai) fields.push(ai.purpose, ai.input, ai.output)
  }
  const evidence = fields.map(normalize)
  const tokens = new Set(evidence.flatMap(terms))
  const reviewTerms = [...requested].filter(term => !tokens.has(term) &&
    !(/\p{Script=Han}/u.test(term) && evidence.some(field => field.includes(term))))
  return {
    source: plan ? 'plan' : 'instruction',
    reviewTerms: reviewTerms.slice(0, 24),
    truncated: reviewTerms.length > 24,
    guidance: '仅为字面差异线索。按最新范围核对近义表达、删减、产物及实际操作。不得据此强制补项或判定通过，空列表也不能证明已实现。',
  }
}
