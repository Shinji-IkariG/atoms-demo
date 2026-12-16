import { z } from 'zod'

function sentence(max: number) {
  return z.string().trim().min(1).max(max)
    .refine(s => s.isWellFormed() && !s.includes('\0'))
}
const question = z.strictObject({
  question: sentence(120),
  choices: z.array(sentence(96)).min(2).max(3)
    .refine(choices => new Set(choices).size === choices.length),
})
export const blueprint = z.strictObject({
  goal: sentence(180),
  steps: z.array(sentence(140)).min(1).max(4),
  storage: sentence(160),
  checks: z.array(sentence(160)).min(1).max(3),
  limits: z.array(sentence(150)).max(3),
  questions: z.array(question).max(2)
    .refine(items => new Set(items.map(x => x.question)).size === items.length),
})
export type Blueprint = z.infer<typeof blueprint>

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
