import { z } from 'zod'
import { scenario } from '../shared/checks.ts'
import { agentBuild, agentClarification, agentPlan, type AgentBrief } from '../shared/contracts.ts'
import { blueprint } from '../shared/intent.ts'

// Require a valid blueprint before the shared legacy fallbacks can discard it.
const notes = agentPlan.shape.notes.max(180)
const plan = agentPlan.extend({ blueprint, notes })
const pause = plan.extend({
  files: z.null(), scenario: z.null(), suggestions: z.tuple([]),
})
const build = agentBuild.safeExtend({
  blueprint, notes, scenario: scenario.nullable(),
}).refine(({ scenario }) => {
  // A saved record may repeat the input in a separate list, including on reopen.
  const last = scenario?.steps.at(-1)
  if (!last || (last.action !== 'value' && last.action !== 'contains')) return true
  return !scenario?.steps.some(step =>
    (step.action === 'fill' || step.action === 'select') &&
    step.selector === last.selector && step.value === last.value)
})

export function normalizeDecision(input: AgentBrief, output: string) {
  try {
    const value = JSON.parse(output)
    if (input.kind === 'plan') return plan.parse(value)
    if (value.files === null && !input.plan) {
      const { title, notes, blueprint } = pause.parse(value)
      return agentClarification.parse({ title, notes, blueprint, clarify: true })
    }
    return build.parse(value)
  } catch {
    // Model text in parser errors must not influence login or quota detection.
    throw Error('Invalid model response')
  }
}
