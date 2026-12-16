import { useEffect, useRef, useState } from 'react'
import type { Reopened } from '../../shared/checks.ts'
import type { Version } from '../../shared/contracts.ts'
import { reopenPlan } from '../../shared/reopen.ts'
import { reopen } from './useChecks.ts'

const messages:Record<Reopened,string> = {
  ok:'当前版已读取并保留样本，页面上也能看到它。',
  'not-written':'未确认旧版写入样本，无法检查当前版。',
  'not-read':'未观察到当前版读取样本，可能需要其他操作才能加载。',
  'not-retained':'当前版读取了样本，但未确认样本仍保存在副本中。',
  'not-visible':'当前版已读取并保留样本，但未在检查位置看到它。显示位置可能已变。',
  inconclusive:'检查未能完成，暂时无法判断。',
}

export function CrossVersionCheck({ source, current }:{ source:Version, current:Version }) {
  const [status, setStatus] = useState<Reopened | 'running' | 'idle'>('idle')
  const attempt = useRef<AbortController | null>(null)
  useEffect(() => () => attempt.current?.abort(), [])
  const oldPlan = reopenPlan(source.scenario)
  const newPlan = reopenPlan(current.scenario)

  async function toggle() {
    if (attempt.current) {
      attempt.current.abort()
      attempt.current = null
      setStatus('idle')
      return
    }
    const controller = new AbortController()
    attempt.current = controller
    setStatus('running')
    const result = await reopen(source, controller.signal, current).catch(() => null)
    if (controller.signal.aborted) return
    attempt.current = null
    setStatus(result ?? 'inconclusive')
  }

  return <div className="cross-version">
    <strong>数据沿用 · v{source.number} → 当前 v{current.number}</strong>
    {!oldPlan ? <p>旧版没有适用的写入和重开步骤，无法检查旧版数据沿用。</p> : <>
      <p>仅在隔离副本中试写一条随机样本，不读写项目数据，也不更新检查报告。
        {!newPlan ? '当前版未指定可用的检查位置，沿用旧版位置。' :
          newPlan.target !== oldPlan.target && '显示目标已变化，按当前版位置检查。'}</p>
      <button className="tool" onClick={toggle}>{status === 'running' ? '取消检查' : '检查旧版数据沿用'}</button>
      <div role="status">{status === 'running' ? '正在检查样本…' : status !== 'idle' &&
        <p>{messages[status]}仅覆盖本次样本，不能据此判断真实记录是否丢失。</p>}</div>
    </>}
  </div>
}
