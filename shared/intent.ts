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
export const architecture = z.strictObject({
  audience: sentence(120),
  modules: z.array(sentence(140)).min(1).max(7),
  flow: sentence(240),
  ai: z.strictObject({
    purpose: sentence(140), input: sentence(160), output: sentence(160),
  }).nullable(),
  recovery: sentence(160),
})
export type Architecture = z.infer<typeof architecture>
export const blueprint = z.strictObject({
  goal: sentence(180),
  architecture: architecture.optional(),
  steps: z.array(sentence(140)).min(1).max(7),
  storage: sentence(160),
  checks: z.array(sentence(160)).min(1).max(6),
  limits: z.array(sentence(150)).max(4),
  questions: z.array(question).max(2)
    .refine(items => new Set(items.map(x => x.question)).size === items.length),
})
export type Blueprint = z.infer<typeof blueprint>

// Optional progress data. A draft is never a proposal, an approval or a build input.
export const planPreview = z.strictObject({
  goal: blueprint.shape.goal,
  modules: architecture.shape.modules,
})
export type PlanPreview = z.infer<typeof planPreview>

export { isProposal, planText } from './intent-view.ts'
