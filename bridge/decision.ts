import { z } from 'zod'
import { agentBuild, agentClarification, agentPlan, type AgentBrief } from '../shared/contracts.ts'
import { architecture, blueprint as sharedBlueprint } from '../shared/intent.ts'

// SDK responses require a blueprint even though shared contracts allow legacy omissions.
export const blueprint = sharedBlueprint.extend({ architecture })
const notes = agentPlan.shape.notes.max(180)
const plan = agentPlan.extend({ blueprint, notes })
const pause = plan.extend({
  files: z.null(), scenario: z.null(), suggestions: z.tuple([]),
})
// Keep agentBuild's optional scenario fallback. Only runtime can observe state changes.
const build = agentBuild.safeExtend({ blueprint, notes })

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
