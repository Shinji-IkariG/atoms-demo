import { GenerationContext } from './GenerationContext.ts'
import { useContext, useRef, useState } from 'react'
import type { Job, VersionInfo } from '../../shared/contracts.ts'
import type { Blueprint } from '../../shared/intent.ts'
import { architectureRows } from '../../shared/intent-view.ts'
import { recall, remember } from './client.ts'
import { approvedCriteria } from './approved-criteria.ts'
import { ApprovedCriteria } from './ApprovedCriteria.tsx'
import { CheckScope } from './CheckPanel.tsx'
import './intent.css'

type Props = { checking:boolean, manual:boolean, projectId:string, version:VersionInfo, brief:Blueprint, job?:Job, jobs?:Job[], suggest?:(text:string)=>boolean }

function origin(job:Job) {
  if (job.kind === 'edit') return job.baseId === null ? '项目副本' : '手动保存'
  return job.plan ? '确认计划后构建' : '直接生成'
}

export function IntentView({ checking, manual, projectId, version, brief, job, jobs, suggest }: Props) {
  const unavailable = useContext(GenerationContext) === 'unavailable'
  const matching = job?.id === version.id ? job : jobs?.find(item => item.id === version.id)
  const source = matching?.status === 'complete' && matching.kind !== 'plan' &&
    !matching.blueprint?.questions.length ? matching : undefined
  const base = source?.baseId && jobs?.find(item => item.id === source.baseId && item.status === 'complete' && item.kind !== 'plan')
  const criteria = approvedCriteria(source?.kind === 'build' ? source.plan : null)
  const acceptance = useRef<HTMLHeadingElement>(null)
  const key = 'acceptance-' + projectId + '-' + version.id
  const [done, setDone] = useState(() => {
    const saved = recall<unknown>(key, null)
    return brief.checks.map((_, i) => Array.isArray(saved) && saved[i] === true)
  })
  const remaining = done.filter(value => !value).length
  const [saved, setSaved] = useState(true)
  function toggle(index:number) {
    const next = done.map((value, i) => i === index ? !value : value)
    setDone(next)
    setSaved(remember(key, next))
  }
  return <section className="data-panel intent-view" aria-label="版本目标">
    <h2>版本 {version.number} · 目标</h2>
    {manual && <p className="manual-hint">手动模式 · 以下为原版设计。AI 功能未启用，请仅勾选实际完成的验收项。</p>}
    <div aria-live="polite">
      {checking ? <p><b>自动检查中…</b> 可先在预览中逐项人工验收。</p>
        : <CheckScope report={version.verification}/>}
    </div>
    {done.length > 0 && <>
      <p><b>{remaining ? `人工验收清单还有 ${remaining} 项待核对` : '人工验收清单已全部勾选'}</b></p>
      <button type="button" className="link" onClick={() => {
        acceptance.current?.focus()
        acceptance.current?.scrollIntoView({ block:'start' })
      }}>对照版本 {version.number} 的 {brief.checks.length} 项人工验收</button>
    </>}
    <p>{brief.goal}</p>
    {criteria.length > 0 && <ApprovedCriteria manual={manual} scope={projectId+'-'+version.id} number={version.number} items={criteria} suggest={suggest}/>}
    <details className="decision-trace">
      <summary>这版的依据</summary>
      <dl>
        {source ? <>
          <div><dt>版本 {version.number} · {origin(source)}</dt>
            {source.kind === 'build' && <dt>来源需求</dt>}
            <dd>{source.instruction}</dd>
            {source.baseId && <dd>基线版本 · {source.baseId}{base && `（${origin(base)}）`}</dd>}
          </div>
          {source.selection && <div><dt>选中元素</dt><dd>{source.selection}</dd></div>}
          {source.plan && <div><dt>确认后提交的方案与选择</dt><dd>{source.plan}</dd></div>}
        </> : <div><dt>版本来源</dt><dd>未取得对应的构建记录。</dd></div>}
        <div><dt>本版说明</dt><dd>{version.notes}</dd></div>
        <div><dt>应用内 AI 发送范围</dt>
          {manual ? <dd>手动模式下不会向 AI 发送资料。</dd> : unavailable ? <dd>当前工作区无法调用应用内 AI，可要求改为手动输入。</dd> : version.contentAI ? <>
            {brief.architecture?.ai && <dd>计划发送的内容 · {brief.architecture.ai.input}</dd>}
            <dd>确认构建不会授权发送。每次只发送在工作区单独确认的指令和原文，请勿提交敏感信息。</dd>
          </> : <dd>此版本未开启应用内 AI 请求。</dd>}
        </div>
      </dl>
    </details>
    {brief.architecture && <>
      <h3>应用设计</h3>
      <dl>{architectureRows(brief.architecture).map(([label, lines]) =>
        <div key={label}>
          <dt>{label}</dt>
          {lines.map((line,i) => <dd key={i}>{line}</dd>)}
        </div>)}</dl>
      {unavailable && brief.architecture.ai && <p><strong>原方案中的应用内 AI 当前无法调用。</strong>可要求改为手动输入。</p>}
      {!manual && !unavailable && brief.architecture.ai && <p>构建只生成应用。使用应用内 AI 时，每次都要核对指令和原文，单独确认并计入个人 Codex 用量。自动检查只覆盖离线行为。</p>}
    </>}
    <h3>操作步骤</h3>
    <ol>{brief.steps.map((step,i) => <li key={i}>{step}</li>)}</ol>
    <h3>数据</h3>
    <p>{brief.storage}</p>
    {!!brief.limits.length && <>
      <h3>限制</h3>
      <ul>{brief.limits.map((line,i) => <li key={i}>{line}</li>)}</ul>
    </>}
    <h3 ref={acceptance} tabIndex={-1}>人工验收 · {done.length - remaining} / {done.length}</h3>
    <p>请在预览中逐项核对。勾选仅保存在本标签页，不影响自动检查结果。</p>
    {brief.checks.map((line,i) => <label key={i}>
      <input type="checkbox" checked={done[i]} onChange={() => toggle(i)}/>{line}
    </label>)}
    {!saved && <p role="alert">无法保存勾选进度，离开此页后可能丢失。</p>}
  </section>
}
