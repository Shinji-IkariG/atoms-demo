import { useEffect, useRef, useState } from 'react'
import type { Job } from '../../shared/contracts.ts'
import { revisionSummary } from './revision.ts'
import './planning-now.css'

export function PlanningNow({ job }: { job: Job }) {
  if (job.kind !== 'plan' || job.status !== 'running') return null
  return <RunningPlan key={job.id} job={job} />
}

function RunningPlan({ job }: { job: Job }) {
  const [now, setNow] = useState(() => Date.now())
  const [expanded, setExpanded] = useState(false)
  const [overflow, setOverflow] = useState(false)
  const requirement = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    const element = requirement.current
    if (!element || expanded) return
    const observer = new ResizeObserver(() => setOverflow(element.scrollHeight > element.clientHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [expanded, job.instruction])

  const revision = revisionSummary(job.instruction)
  const stage = job.events.at(-1)?.stage
  const title = stage === 'checking' ? '正在检查方案' :
    job.events.at(-1)?.phase === 'design' ? '正在复核业务流程' :
    stage === 'generating' ? '正在整理方案' : '已收到需求'
  const seconds = Math.max(0, Math.floor((now - job.createdAt) / 1000))
  return <section className="planning-now" aria-label="方案进度">
    <div className="planning-now-heading">
      <h2><span role="status">{title}</span></h2>
      <span role="timer">已用 {seconds} 秒</span>
    </div>
    <div className="planning-now-original">
      <h3>{revision ? '本轮修改' : '原始需求'}</h3>
      <p ref={requirement} dir="auto" className={expanded ? '' : 'planning-now-short'}>{revision || job.instruction}</p>
      {(expanded || overflow) && <button type="button" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>{expanded ? '收起需求' : '展开全部需求'}</button>}
    </div>
    <h3>接下来</h3>
    <ol>
      <li>{revision ? '根据你的反馈调整方案，不会直接开始构建。' : '先给出方案，如有需要会列出待确认的问题。'}</li>
      <li>你可以修改方案、补充需求并回答问题。</li>
      <li>只有你确认方案后，才会开始构建。</li>
    </ol>
  </section>
}
