import { z } from 'zod'
import { MAX_PROMPT, MAX_TITLE } from './limits.ts'

const title = z.string().trim().min(1).max(MAX_TITLE)
const prompt = z.string().trim().min(1).max(MAX_PROMPT)

// 客户端在第一次提交时分配 id，重试沿用同一个 id。
export const createProject = z.strictObject({
  id: z.uuid(),
  prompt,
  title: title.optional(),
})

export const updateProject = z.strictObject({
  revision: z.int().positive(),
  title: title.optional(),
  prompt: prompt.optional(),
  favorite: z.boolean().optional(),
}).refine(value => Object.keys(value).length > 1)

export type CreateProject = z.infer<typeof createProject>
export type UpdateProject = z.infer<typeof updateProject>

export interface Project {
  id: string
  title: string
  prompt: string
  favorite: boolean
  revision: number
  createdAt: number
  updatedAt: number
}

export type ProblemCode =
  | 'INVALID_REQUEST' | 'NOT_FOUND' | 'CONFLICT' | 'TOO_LARGE'
  | 'BAD_ORIGIN' | 'SESSION_REQUIRED' | 'UNAVAILABLE'

export interface Problem {
  code: ProblemCode
  message: string
}

export function initialTitle(text: string) {
  const line = text.trim().split(/[\n。！？!?]/u)[0]?.trim() || '未命名项目'
  const chars = Array.from(line)
  return chars.length > 24 ? chars.slice(0, 24).join('') + '…' : line
}
