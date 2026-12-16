import { z } from 'zod'

const field = z.string().max(160).refine(s => s.isWellFormed() && !s.includes('\0'))
const controls = new Set(['fill', 'select', 'click'])
const step = z.strictObject({
  action: z.enum(['fill', 'select', 'click', 'contains', 'visible', 'checked', 'value']),
  selector: field.trim().min(1), value: field,
})
export const scenario = z.strictObject({
  name: field.trim().min(1).max(80),
  steps: z.array(step).min(2).max(8),
}).refine(s => s.steps.some(v => controls.has(v.action)) &&
  !controls.has(s.steps.at(-1)!.action) &&
  s.steps.every(v => v.action !== 'contains' || !!v.value.trim()))

// Reports contain only enumerated observations. No DOM, records or raw error strings.
const observed = z.strictObject({
  result: z.enum(['ok', 'blank', 'runtime', 'timeout', 'missing', 'disabled', 'mismatch', 'storage', 'navigation']),
  overflow: z.boolean().nullable(),
  step: z.int().min(0).max(8), wrote: z.boolean(),
})
export const reportInput = z.strictObject({
  runId: z.uuid(), previousRunId: z.uuid().nullable(), checker: z.literal(1),
  desktop: observed, mobile: observed, previous: observed.nullable(),
})
export type Scenario = z.infer<typeof scenario>
export type Observation = z.infer<typeof observed>
export type ReportInput = z.infer<typeof reportInput>
export type Report = ReportInput & { at: number }
