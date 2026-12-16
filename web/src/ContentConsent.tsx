import { useLayoutEffect, useRef } from 'react'
import type { useContent } from './useContent.ts'
import './content.css'

export function ContentConsent(props:NonNullable<ReturnType<typeof useContent>['dialog']> & { projectTitle:string, versionNumber:number }) {
  const { instruction, input, confirm, cancel, waiting, error } = props
  const dialog = useRef<HTMLDialogElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    cancelButton.current?.focus()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} className="help content-consent" aria-labelledby="content-heading"
    onCancel={event => { event.preventDefault(); cancel() }}>
    <h2 id="content-heading">{error ? '生成失败' : waiting ? '正在生成内容…' : '确认本次 AI 生成？'}</h2>
    <p className="content-origin"><bdi>{props.projectTitle}</bdi> · v{props.versionNumber}</p>
    {error ? <p role="alert">{error}</p> : <>
      <p>本次将向模型发送以下全文，使用个人账户额度。请勿发送敏感信息。</p>
      <div className="content-fields" tabIndex={0}>
        <h3>指令</h3><pre>{instruction}</pre>
        <h3>输入文本</h3><pre>{input}</pre>
      </div>
    </>}
    <footer>
      <button ref={cancelButton} className="tool" onClick={cancel}>{error ? '返回应用' : waiting ? '停止生成' : '取消'}</button>
      {!error && <button disabled={waiting} className="primary" onClick={event => {
        if (event.isTrusted) confirm()
      }}>确认并发送</button>}
    </footer>
  </dialog>
}
