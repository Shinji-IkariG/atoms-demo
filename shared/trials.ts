import type { AppState, SourceFiles } from './contracts.ts'

export const previewKeys = ['editorial', 'repair', 'cups'] as const
export type PreviewKey = typeof previewKeys[number]
export type TrialSnapshot = Pick<AppState, 'values'> & { revision: string }
export type TrialPreview = TrialSnapshot & { title: string, files: SourceFiles }
