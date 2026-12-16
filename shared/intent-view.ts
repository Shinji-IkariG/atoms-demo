import type { Blueprint } from './intent.ts'

// The text a user edits and approves is authoritative. Do not append an older
// model-written outline to it afterwards.
export function planText(brief: Blueprint) {
  return [
    brief.goal,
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
