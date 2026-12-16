import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import type { useContent } from './useContent.ts'
import './content.css'
import './consent-detail.css'

export function ContentConsent(props:NonNullable<ReturnType<typeof useContent>['dialog']> & { projectTitle:string, versionNumber:number, frameRef:RefObject<HTMLIFrameElement | null> }) {
  const { instruction, input, confirm, cancel, waiting, error, frameRef } = props
  const dialog = useRef<HTMLDialogElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  // Each request has its own confirm callback, even when the text is identical.
  const [readyFor, setReadyFor] = useState<typeof confirm>()
  useLayoutEffect(() => {
    const element = dialog.current!
    const preview = frameRef.current
    // A cross-process frame can finish taking focus after its request opens
    // the modal. Only reclaim that transfer, never a real window blur or Tab.
    let recovery = 0
    function frameBlur() {
      if (element.open && document.hasFocus() && preview && document.activeElement === preview) {
        cancelAnimationFrame(recovery)
        recovery = requestAnimationFrame(() => {
          if (document.hasFocus() && document.activeElement === preview) cancelButton.current?.focus({ preventScroll:true })
        })
      }
    }
    window.addEventListener('blur', frameBlur)
    element.showModal()
    cancelButton.current?.focus()
    // Ignore a second tap landing on the same spot as the preview control.
    const timer = window.setTimeout(() => setReadyFor(() => confirm), 450)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('blur', frameBlur)
      cancelAnimationFrame(recovery)
      element.close()
      if (document.hasFocus() && document.activeElement === document.body) preview?.focus({ preventScroll:true })
    }
  }, [confirm, frameRef])
  useLayoutEffect(() => {
    if (waiting || error) cancelButton.current?.focus({ preventScroll:true })
  }, [waiting, error])
  return <dialog ref={dialog} className="help content-consent" aria-labelledby="content-heading"
    aria-describedby={error ? undefined : 'content-scope'}
    onCancel={event => { event.preventDefault(); cancel() }}>
    <h2 id="content-heading">{error ? '生成失败' : waiting ? '正在生成内容…' : '确认本次 AI 生成？'}</h2>
    <p className="content-origin"><bdi>{props.projectTitle}</bdi> · v{props.versionNumber}</p>
    {error ? <p role="alert">{error}</p> : <>
      <p id="content-scope">仅本次将以下指令和输入全文发给模型生成内容，使用个人账户额度。{!waiting && '拒绝则不发送。请勿发送敏感信息。'}</p>
      <div className="content-fields" role="region" aria-label="本次发送的指令和输入文本" tabIndex={0}>
        <p className="content-hint">下次发送仍需确认。内容较长时向下滚动查看全文</p>
        <h3>指令</h3><pre>{instruction}</pre>
        <h3>输入文本</h3><pre>{input}</pre>
      </div>
    </>}
    <footer>
      <button ref={cancelButton} className="tool" onClick={cancel}>{error ? '返回应用' : waiting ? '停止生成' : '取消'}</button>
      {!error && <button disabled={waiting || readyFor !== confirm} className="primary" onClick={event => {
        if (event.isTrusted) confirm()
      }}>确认并发送</button>}
    </footer>
  </dialog>
}
