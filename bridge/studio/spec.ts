import { z } from 'zod'

// Validate before trimming so leading controls and overlong instructions cannot disappear.
function plain(max: number) {
  return z.string().max(max)
    .refine(value => value.length <= max && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>`]/u.test(value))
    .trim().min(1)
}

function distinct(values: string[]) {
  return new Set(values.map(value => value.normalize('NFKC').toLowerCase())).size === values.length
}

function options(length: number, count: number) {
  return z.array(plain(length)).min(1).max(count).refine(distinct)
}

const format = z.strictObject({
  id: z.enum(['article', 'graphic', 'script', 'video', 'campaign', 'social']),
  label: plain(24),
  hint: plain(120),
  instruction: plain(300),
})

export const studioConfig = z.strictObject({
  title: plain(48),
  subtitle: plain(120),
  entity: plain(16),
  focus: plain(180),
  topics: options(80, 12),
  channels: options(32, 12),
  formats: z.array(format).min(1).max(format.shape.id.options.length)
    .refine(items => distinct(items.map(item => item.id)) && distinct(items.map(item => item.label))),
  ai: z.boolean(),
  calendar: z.boolean(),
  insights: z.boolean(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
})

export type StudioConfig = z.infer<typeof studioConfig>

// Codex receives the structural constraints. Local parsing also checks text and uniqueness.
const { $schema, ...studioConfigSchema } = z.toJSONSchema(studioConfig, { io: 'input' })
export { studioConfigSchema }

export function parseStudio(raw: unknown): StudioConfig {
  try {
    return studioConfig.parse(raw)
  } catch {
    throw new Error('内容工作区配置无效')
  }
}
