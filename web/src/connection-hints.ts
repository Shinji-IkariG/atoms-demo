import type { Job, Provider } from '../../shared/contracts.ts'

// Jobs persist only the final message. Match the two server/provider.ts errors exactly.
export function connectionFailure(job: Job) {
  if (job.status !== 'failed' || job.kind === 'edit') return
  if (job.notes === 'Codex 登录不可用，请在服务器上检查授权后重试。') return 'login'
  if (job.notes === 'Codex 当前用量已受限，请稍后重试。') return 'limit'
}

export function failureNotes(job: Job, provider?: Provider) {
  const failure = connectionFailure(job)
  if (!failure || provider === 'local') return job.notes
  if (failure === 'limit') return provider === 'service'
    ? '生成服务用量已受限，请稍后重试。若持续受限，请联系部署者。'
    : '生成服务用量已受限，请稍后重试。'
  return provider === 'service'
    ? '生成服务授权不可用，请联系部署者检查授权，恢复后再重试。'
    : '生成服务授权不可用，请稍后重试。'
}
