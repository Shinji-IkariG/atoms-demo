import { useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { ContentBrief, ContentRequest } from '../../shared/content.ts'
import { CONTENT_TIMEOUT, MAX_AI_INPUT, MAX_AI_INSTRUCTION, MAX_AI_OUTPUT } from '../../shared/limits.ts'

type Scope = { projectId:string, versionId:string, revision:number, enabled:boolean }
type Request = ContentBrief & { token:string }
type Dialog = ContentBrief & { waiting:boolean, error?:string, confirm:()=>void, cancel:()=>void }

function valid(value:unknown, max:number): value is string {
  return typeof value === 'string' && value.length <= max && value.isWellFormed() && !!value.trim() &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(value)
}

function failure(status:number) {
  switch (status) {
    case 400: return '请检查指令和输入内容。'
    case 403: return '此应用没有生成权限。'
    case 404:
    case 409: return '项目或请求已失效，请刷新后重试。'
    case 429: return '请求过于频繁或生成中，请稍后再试。'
    case 504: return '生成超时，请稍后再试。'
    default: return '暂时无法生成内容，请稍后再试。'
  }
}

export function useContent(channel:RefObject<MessagePort | null>, scope:Scope) {
  const { enabled, projectId, versionId, revision } = scope
  const [dialog, show] = useState<Dialog | null>(null)
  const pageHidden = useRef(false)
  const last = useRef(-1)
  const receive = useRef<(request:Request)=>void>(() => {})
  const available = () => enabled && !pageHidden.current && !document.hidden && document.hasFocus()
  // Each effect owns its own request. A stale callback cannot settle a newer one.
  useLayoutEffect(() => {
    let dismiss: (()=>void) | undefined
    function access(active:boolean) {
      if (!active) dismiss?.()
      channel.current?.postMessage({ type:'content-access', enabled:active })
    }
    let recheck:number | undefined
    function visibility() {
      if (recheck !== undefined) cancelAnimationFrame(recheck)
      const active = available()
      access(active)
      // Focus can return directly to the iframe after visibilitychange.
      if (!active && enabled && !pageHidden.current && !document.hidden) {
        recheck = requestAnimationFrame(() => {
          if (available()) access(true)
        })
      }
    }
    function hide() { pageHidden.current = true; visibility() }
    function restore() { pageHidden.current = false; visibility() }
    visibility()
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', restore)
    window.addEventListener('focus', visibility)
    window.addEventListener('blur', visibility)
    document.addEventListener('visibilitychange', visibility)
    receive.current = ({ token, instruction, input }) => {
      const port = channel.current
      if (!port || typeof token !== 'string' || !/^[0-9]{1,12}$/.test(token) || Number(token) <= last.current) return
      last.current = Number(token)
      function reply(result:{error:string} | {text:string}) {
        if (port === channel.current) port?.postMessage({ type:'content-result', token, ...result })
      }
      const allowed = () => available() && channel.current === port
      // The port identifies the frame. Focus may still be moving when a click posts a request.
      // Sending also requires a separate trusted click in the host dialog.
      if (!allowed() || dismiss || document.querySelector('dialog[open]') || !navigator.userActivation?.isActive) {
        return reply({ error:'请在当前预览中主动操作后再试。' })
      }
      if (!valid(instruction, MAX_AI_INSTRUCTION) || !valid(input, MAX_AI_INPUT)) return reply({ error:failure(400) })

      const controller = new AbortController()
      let timer:number | undefined
      let settled = false
      function cancel() {
        if (dismiss !== cancel) return
        dismiss = undefined
        clearTimeout(timer)
        controller.abort()
        if (!settled) reply({ error:'已取消生成。' })
        show(null)
      }
      function fail(error:string) {
        if (dismiss !== cancel || settled) return
        settled = true
        clearTimeout(timer)
        controller.abort()
        reply({ error })
        show({ instruction, input, confirm, cancel, waiting:false, error })
      }
      async function confirm() {
        if (!allowed() || dismiss !== cancel || timer !== undefined || settled) return
        const deadline = performance.now() + CONTENT_TIMEOUT
        timer = window.setTimeout(() => fail(failure(504)), CONTENT_TIMEOUT)
        show({ instruction, input, confirm, cancel, waiting:true })
        try {
          const id = crypto.randomUUID()
          const body:ContentRequest = { id, revision, confirmed:true, instruction, input }
          const response = await fetch('/api/projects/' + projectId + '/versions/' + versionId + '/content', {
            method:'POST', redirect:'error', signal:controller.signal,
            headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body),
          })
          if (response.status !== 200) return fail(failure(response.status))
          const value = await response.json()
          if (!allowed() || controller.signal.aborted || dismiss !== cancel) return
          if (performance.now() >= deadline) return fail(failure(504))
          if (value?.id !== id || !valid(value.text, MAX_AI_OUTPUT)) return fail(failure(503))
          settled = true
          reply({ text:value.text })
          cancel()
        } catch { fail(failure(503)) }
      }
      dismiss = cancel
      show({ instruction, input, confirm, cancel, waiting:false })
    }
    return () => {
      if (recheck !== undefined) cancelAnimationFrame(recheck)
      access(false)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('focus', visibility)
      window.removeEventListener('blur', visibility)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [channel, enabled, projectId, versionId, revision])
  return { receive, dialog, available }
}
