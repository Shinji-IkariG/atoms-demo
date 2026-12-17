import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import type { Job } from '../../shared/contracts.ts'
import { revisionSummary } from './revision.ts'
import './planning-now.css'
import './activity-state.css'

export function PlanningNow({ job, reconnecting }: { job: Job, reconnecting: boolean }) {
  if (job.kind !== 'plan' || job.status !== 'running') return null
  return <RunningPlan key={job.id} job={job} reconnecting={reconnecting} />
}

function RunningPlan({ job, reconnecting }: { job: Job, reconnecting: boolean }) {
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
  const event = job.events.at(-1)
  const preview = event?.stage === 'generating' && event.phase === 'design' ? event.planPreview : undefined
  const title = event?.stage === 'checking' ? '正在检查方案' :
    event?.phase === 'discovery' ? '正在梳理需求' :
    event?.phase === 'design' ? '正在复核业务流程' :
    event?.stage === 'generating' ? '正在整理方案' : '已收到需求'
  const seconds = Math.max(0, Math.floor((now - job.createdAt) / 1000))
  return <section className="planning-now" aria-label="方案进度">
    <div className="planning-now-heading">
      <LoaderCircle size={19} aria-hidden="true"/>
      <h3 role="status">{reconnecting ? '正在重新连接，上次状态为' : ''}{title}</h3>
      <span role="timer">已用 {seconds >= 60 && Math.floor(seconds / 60) + ' 分 '}{seconds % 60} 秒</span>
    </div>
    <p className="activity-return">任务已提交，可以关闭页面。请在同一浏览器的 Cookie 有效期内重新打开项目。离开前请复制未发送的内容。</p>
    {preview && <section className="planning-direction" aria-label="初步方向">
      <h3>初步方向 · 复核中</h3>
      <p>非最终方案，暂不能批准。无需再次发送。</p>
      <p dir="auto"><strong>目标　</strong>{preview.goal}</p>
      <details open={preview.modules.length <= 3 && preview.modules.every(item => item.length <= 32)}>
        <summary>预计模块（{preview.modules.length} 项）</summary>
        <ul>{preview.modules.map((item, index) => <li key={index} dir="auto">{item}</li>)}</ul>
      </details>
    </section>}
    <div className="planning-now-original">
      <h3>{revision ? '本轮修改' : '原始需求'}</h3>
      <p ref={requirement} dir="auto" className={expanded ? '' : 'planning-now-short'}>{revision || job.instruction}</p>
      {(expanded || overflow) && <button type="button" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>{expanded ? '收起需求' : '展开全部需求'}</button>}
    </div>
    <p>{revision ? '新方案会留给你再次确认。' : '方案准备好后，你可以修改内容、回答问题。'}
      <strong>只有你批准后才会构建。</strong></p>
    <p>等待时可以先回到对话写补充，稍后再决定是否加入方案。</p>
  </section>
}
