import { useState } from 'react'
import type { VersionInfo } from '../../shared/contracts.ts'
import type { Blueprint } from '../../shared/intent.ts'
import { architectureRows } from '../../shared/intent-view.ts'
import { recall, remember } from './client.ts'
import './intent.css'

type Props = { projectId:string, version:VersionInfo, brief:Blueprint }

export function IntentView({ projectId, version, brief }: Props) {
  const key = 'acceptance-' + projectId + '-' + version.id
  const [done, setDone] = useState(() => {
    const saved = recall<unknown>(key, null)
    return brief.checks.map((_, i) => Array.isArray(saved) && saved[i] === true)
  })
  const [saved, setSaved] = useState(true)
  function toggle(index:number) {
    const next = done.map((value, i) => i === index ? !value : value)
    setDone(next)
    setSaved(remember(key, next))
  }
  return <section className="data-panel intent-view" aria-label="版本目标">
    <h2>版本 {version.number} · 目标</h2>
    <p>{brief.goal}</p>
    {brief.architecture && <>
      <h3>应用设计</h3>
      <dl>{architectureRows(brief.architecture).map(([label, lines]) =>
        <div key={label}>
          <dt>{label}</dt>
          {lines.map((line,i) => <dd key={i}>{line}</dd>)}
        </div>)}</dl>
      {brief.architecture.ai && <p>构建只生成应用。使用应用内 AI 时，每次都要核对指令和原文，单独确认并计入个人 Codex 用量。自动检查只覆盖离线行为。</p>}
    </>}
    <h3>操作步骤</h3>
    <ol>{brief.steps.map((step,i) => <li key={i}>{step}</li>)}</ol>
    <h3>数据</h3>
    <p>{brief.storage}</p>
    {!!brief.limits.length && <>
      <h3>限制</h3>
      <ul>{brief.limits.map((line,i) => <li key={i}>{line}</li>)}</ul>
    </>}
    <h3>人工验收 · {done.filter(Boolean).length} / {done.length}</h3>
    <p>请在预览中逐项核对。勾选仅保存在本标签页，不影响自动检查结果。</p>
    {brief.checks.map((line,i) => <label key={i}>
      <input type="checkbox" checked={done[i]} onChange={() => toggle(i)}/>{line}
    </label>)}
    {!saved && <p role="alert">无法保存勾选进度，离开此页后可能丢失。</p>}
  </section>
}
