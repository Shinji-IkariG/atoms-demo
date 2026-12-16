import type { Architecture, Blueprint } from './intent.ts'

export function architectureRows({ audience, modules, flow, ai, recovery }: Architecture) {
  const rows: [string, string[]][] = [
    ['使用者', [audience]],
    ['模块分工', modules],
    ['数据流转', [flow]],
  ]
  if (ai) {
    rows.push(
      ['应用内 AI 用途', [ai.purpose]],
      ['发送字段', [ai.input]],
      ['返回内容', [ai.output]],
    )
  } else {
    rows.push(['处理方式', ['仅用本地逻辑，不调用应用内 AI。']])
  }
  rows.push(['失败处理', [recovery]])
  return rows
}

// The text a user edits and approves is authoritative. Do not append an older
// model-written outline to it afterwards.
export function planText(brief: Blueprint) {
  return [
    brief.goal,
    ...(brief.architecture ? [
      '', '【应用设计】',
      ...architectureRows(brief.architecture).flatMap(([label, lines]) =>
        lines.map(line => label + ' · ' + line)),
      '', '【操作与验收】',
    ] : []),
    ...brief.steps.map((step, index) => (index + 1) + '. ' + step),
    '数据 · ' + brief.storage,
    ...brief.limits.map(line => '范围 · ' + line),
    ...brief.checks.map(line => '验收 · ' + line),
  ].join('\n')
}

export function isProposal(job: {
  kind: string, status: string, blueprint?: Blueprint | null,
} | undefined) {
  return job?.status === 'complete' &&
    (job.kind === 'plan' || (job.kind === 'build' && !!job.blueprint?.questions.length))
}
