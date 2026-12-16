import { useRef, useState } from 'react'
import { CircleHelp, X } from 'lucide-react'
import type { VersionInfo } from '../../shared/contracts.ts'
import type { Blueprint } from '../../shared/intent.ts'
import './use-guide.css'

type Props = {
  version:VersionInfo, brief?:Blueprint | null, historical:boolean, enabled:boolean, paused:string
}

function capability({ version, historical, enabled, paused }: Props) {
  if (historical) return '历史版本只读，不能调用 AI。请返回当前版本查看可用能力。'
  if (!version.contentAI) return '此版本未启用应用内 AI。如需按输入生成文本，请在编辑器对话中说明需求并重新构建。'
  if (!enabled) return '工作区未开启文本生成。请联系管理员启用本地生成服务后重新打开预览。'
  if (paused) return '应用内 AI 暂不可用。' + paused
  return '此版本可申请 AI 文本生成。请在前台预览中主动触发，每次核对指令和原文后单独确认。发送可能消耗 Codex 额度，请勿发送敏感信息。'
}

export function UseGuide(props: Props) {
  const { version, brief } = props
  const design = brief?.architecture
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  return <>
    <button className="icon guide-trigger" aria-label="如何使用" title="如何使用" aria-haspopup="dialog"
      onClick={() => { setOpen(true); dialog.current?.showModal() }}>
      <CircleHelp size={16}/><span>如何使用</span>
    </button>
    <dialog className="use-guide" ref={dialog} aria-label="如何使用" onClose={() => setOpen(false)}>
      <header>如何使用 · 版本 {version.number}
        <button className="icon" aria-label="关闭使用说明" onClick={() => dialog.current?.close()}><X size={16}/></button>
      </header>
      {open && <div className="guide-body">
        {brief ? <>
          <strong>{brief.goal}</strong>
          <ol>{brief.steps.map((step,i) => <li key={i}>{step}</li>)}</ol>
          <p>数据 · {brief.storage}</p>
        </> : <p>此版本没有操作说明，请按应用内提示操作。</p>}
        <section>
          <strong>应用内 AI</strong>
          <p>{capability(props)}</p>
          {design?.ai && <>
            <p>设计用途 · {design.ai.purpose}</p>
            <p>预计发送字段 · {design.ai.input}</p>
            <p>预计返回 · {design.ai.output}</p>
          </>}
          <small>以上为能力说明，自动检查不验证真实 AI 调用。</small>
        </section>
        {design && <p>失败时 · {design.recovery}</p>}
        {!!brief?.limits.length && <ul>{brief.limits.map((line,i) => <li key={i}>{line}</li>)}</ul>}
      </div>}
    </dialog>
  </>
}
