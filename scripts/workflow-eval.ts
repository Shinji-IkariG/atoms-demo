import { readFileSync } from 'node:fs'
import { z } from 'zod'

// node scripts/workflow-eval.ts < review.json
// Use anonymous codes only. Each approved path identifies one distinct business
// flow across devices. Blueprint entries record plans only. See tests for JSON.
// Exit 0 complete, 1 gaps, 2 invalid input.
const code = z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/)
const status = z.enum(['ok', 'failed', 'pending', 'not-run'])
const byPath = (rows: { path: string }[]) => new Set(rows.map(row => row.path)).size === rows.length
const review = z.strictObject({
  approved: z.array(z.strictObject({
    goal: code, path: code, requiresReopen: z.boolean(),
  })).min(1).refine(byPath),
  blueprint: z.array(code),
  verification: z.array(z.strictObject({
    path: code, desktop: status, mobile: status,
    reopen: z.enum(['ok', 'not-written', 'not-read', 'not-visible', 'inconclusive',
      'not-retained', 'not-run', 'pending']),
  })).refine(byPath),
  manual: z.array(z.strictObject({ path: code, outcome: status })).refine(byPath),
  pending: z.array(code),
})

export function evaluateWorkflow(input: unknown) {
  const data = review.safeParse(input)
  if (!data.success) throw new Error('复盘格式错误，请检查字段、匿名编号及路径是否重复')
  const { approved, blueprint, verification, manual, pending } = data.data
  const checks = new Map(verification.map(row => [row.path, row]))
  const outcomes = new Map(manual.map(row => [row.path, row.outcome]))
  const planned = new Set(blueprint)
  const paths = new Set(approved.map(row => row.path))
  const gaps: string[] = []
  for (const path of new Set([...planned, ...checks.keys(), ...outcomes.keys()])) {
    if (!paths.has(path)) gaps.push(`${path} 未关联获批路径`)
  }
  let verified = 0
  const labels = { failed: '失败', pending: '待核实', 'not-run': '未执行' }
  for (const { goal, path, requiresReopen } of approved) {
    const name = `${goal}/${path}`
    if (!planned.has(path)) gaps.push(`${name} 蓝图未覆盖`)
    const check = checks.get(path)
    if (check?.desktop === 'ok' && check.mobile === 'ok') verified++
    for (const [label, result] of [
      ['桌面验证', check?.desktop], ['移动验证', check?.mobile], ['人工核实', outcomes.get(path)],
    ] as const) {
      if (result !== 'ok') gaps.push(`${name} ${label}${labels[result ?? 'not-run']}`)
    }
    const reopen = check?.reopen ?? 'not-run'
    if (reopen !== 'ok' && (requiresReopen || reopen !== 'not-run')) {
      gaps.push(`${name} 重开未通过（${reopen}）`)
    }
  }
  if (verified < 2) gaps.push('至少需要两条不同的获批路径通过桌面和移动验证')
  for (const item of pending) gaps.push(`待核实 ${item}`)
  return { complete: gaps.length === 0, verified, total: approved.length, gaps }
}

if (import.meta.main) {
  try {
    const result = evaluateWorkflow(JSON.parse(readFileSync(0, 'utf8')))
    console.log(`${result.complete ? '完整通过' : '存在缺项'}，双端验证通过 ${result.verified}/${result.total} 条路径`)
    for (const gap of result.gaps) console.log(`- ${gap}`)
    process.exitCode = result.complete ? 0 : 1
  } catch {
    console.error('输入无效，请检查 JSON、字段、匿名编号及路径是否重复')
    process.exitCode = 2
  }
}
