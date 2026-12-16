import { z } from 'zod'
import { MAX_AI_INSTRUCTION, MAX_AI_INPUT, MAX_AI_OUTPUT } from './limits.ts'

// Keep the original text, including whitespace. The approval dialog shows exactly these fields.
function field(max: number) {
  return z.string().min(1).max(max).refine(s => s.length <= max && s.isWellFormed() && !!s.trim() &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(s))
}
export const contentBrief = z.strictObject({
  instruction: field(MAX_AI_INSTRUCTION), input: field(MAX_AI_INPUT),
})
export const contentRequest = contentBrief.extend({
  id: z.uuid(), revision: z.int().positive().max(2147483647), confirmed: z.literal(true),
})
export const contentOutput = z.strictObject({ text: field(MAX_AI_OUTPUT) })
export const contentResponse = contentOutput.extend({ id:z.uuid() })

export type ContentBrief = z.infer<typeof contentBrief>
export type ContentRequest = z.infer<typeof contentRequest>
export type ContentStatus = 'complete' | 'failed' | 'cancelled' | 'timeout'
export type ContentResponse = z.infer<typeof contentResponse>
