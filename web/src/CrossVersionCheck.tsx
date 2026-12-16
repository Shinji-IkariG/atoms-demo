import { useEffect, useRef, useState } from 'react'
import type { Reopened } from '../../shared/checks.ts'
import type { Version } from '../../shared/contracts.ts'
import { reopenPlan } from '../../shared/reopen.ts'
import { reopen } from './useChecks.ts'

type Direction = 'forward' | 'restore'

function message(direction:Direction, result:Reopened) {
  const [writer, reader] = direction === 'restore' ? ['当前版', '旧版'] : ['旧版', '当前版']
  const messages:Record<Reopened,string> = {
    ok:`${reader}已读取并保留样本，页面上也能看到它。`,
    'not-written':`未确认${writer}写入样本，无法检查${reader}。`,
    'not-read':`未观察到${reader}读取样本，可能需要其他操作才能加载。`,
    'not-retained':`${reader}读取了样本，但未确认样本仍保存在副本中。`,
    'not-visible':`${reader}已读取并保留样本，但未在检查位置看到它。显示位置可能已变。`,
    inconclusive:`检查未能完成，暂时无法判断。`,
  }
  return messages[result]
}

export function CrossVersionCheck({ source, current }:{ source:Version, current:Version }) {
  const [direction, setDirection] = useState<Direction>('forward')
  const [status, setStatus] = useState<Reopened | 'running' | 'idle'>('idle')
  const attempt = useRef<AbortController | null>(null)
  useEffect(() => () => attempt.current?.abort(), [])
  const oldPlan = reopenPlan(source.scenario)
  const newPlan = reopenPlan(current.scenario)

  async function toggle(next:Direction) {
    if (attempt.current) {
      attempt.current.abort()
      attempt.current = null
      setDirection('forward')
      setStatus('idle')
      return
    }
    const controller = new AbortController()
    attempt.current = controller
    setDirection(next)
    setStatus('running')
    const [writer, reader] = next === 'restore' ? [current, source] : [source, current]
    const result = await reopen(writer, controller.signal, reader).catch(() => null)
    if (controller.signal.aborted) return
    attempt.current = null
    setStatus(result ?? 'inconclusive')
  }

  const restoring = direction === 'restore'
  const running = status === 'running'
  return <div className="cross-version">
    <strong>{restoring ? `恢复试读 · 当前 v${current.number} → v${source.number}` :
      `数据沿用 · v${source.number} → 当前 v${current.number}`}</strong>
    {(oldPlan || newPlan) && <p>仅在隔离副本中试写一条随机样本，不读写项目数据，也不更新检查报告。
      {newPlan && '恢复试读由当前版写入样本，交给旧版读取。'}
      {oldPlan && !newPlan && '当前版未指定可用的检查位置，沿用旧版位置。'}
      {newPlan && !oldPlan && '旧版未指定可用的检查位置，沿用当前版位置。'}
      {oldPlan && newPlan && newPlan.target !== oldPlan.target &&
        (restoring ? '显示目标已变化，按旧版位置检查。' : '显示目标已变化，按当前版位置检查。')}</p>}
    {!oldPlan && <p>旧版没有适用的写入和重开步骤，无法检查旧版数据沿用。</p>}
    {!newPlan && <p>当前版没有适用的写入和重开步骤，无法检查恢复后能否读取。</p>}
    <div className="cross-actions">
      {oldPlan && <button className="tool" disabled={running && restoring} onClick={() => toggle('forward')}>
        {running && !restoring ? '取消检查' : '检查旧版数据沿用'}</button>}
      {newPlan && <button className="tool" disabled={running && !restoring} onClick={() => toggle('restore')}>
        {running && restoring ? '取消检查' : '检查恢复后能否读取'}</button>}
    </div>
    <div role="status">{running ? '正在检查样本…' : status !== 'idle' &&
      <p>{message(direction, status)}仅覆盖本次样本，不能据此判断真实记录是否丢失。</p>}</div>
  </div>
}
