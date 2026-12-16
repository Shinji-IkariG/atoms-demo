import { useEffect, useState } from 'react'
import { FileText, LoaderCircle } from 'lucide-react'
import type { Job } from '../../shared/contracts.ts'
import { BuildMilestones } from './BuildMilestones.tsx'
import { stageLabel } from './Chat.tsx'
import './first-build-activity.css'
import './activity-state.css'

type Props = { job: Job, prompt: string, following: boolean, reconnecting: boolean }

function Elapsed({ start }: { start: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - start) / 1000))
  return <span role="timer">已用 {seconds >= 60 && Math.floor(seconds / 60) + ' 分 '}{seconds % 60} 秒</span>
}

export function FirstBuildActivity({ job, prompt, following, reconnecting }: Props) {
  const latest = job.events.at(-1)
  return <section className="first-build" aria-label="首版构建进度" tabIndex={0}>
    <div>
      <header>
        <h2><i aria-hidden="true"><LoaderCircle size={21} className="spin"/></i>构建首版</h2>
        <Elapsed start={job.createdAt}/>
      </header>
      <strong role="status">{reconnecting ? '正在重新连接，上次状态为' : ''}{stageLabel(job)}</strong>
      <BuildMilestones stages={job.events.flatMap(e => e.phase ? [e.phase] : [])}
        active={!reconnecting && latest?.stage === 'generating' && !!latest.phase}/>
      <p className="activity-return">构建可能需要几分钟。可以先回项目库，稍后在同一浏览器的 Cookie 有效期内重新打开项目。离开前请复制未发送的内容。</p>
      <p>无需重复提交。{!job.plan && '如果关键信息不足，可能会在对话中追问。'}
        {following ? '首版生成成功后会在这里打开。' : '已关闭跟随，可在对话中查看结果。'}
        试用后，可以在对话中提出修改。</p>
      <article>
        <h3><FileText size={16}/>{job.plan ? '首版范围 · 已批准的方案与意见' : '首版范围 · 本次构建需求'}</h3>
        <p>{job.plan || job.instruction}</p>
        {(job.plan || job.instruction !== prompt) && <details>
          <summary>查看项目原需求</summary>
          <p>{prompt}</p>
          {job.plan && job.instruction !== prompt && <>
            <h3>本次方案依据的指令</h3>
            <p>{job.instruction}</p>
          </>}
        </details>}
      </article>
    </div>
  </section>
}
