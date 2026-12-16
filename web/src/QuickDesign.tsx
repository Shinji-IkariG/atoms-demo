import { useEffect, useMemo, useState } from 'react'
import type { SourceFiles } from '../../shared/contracts.ts'
import { MAX_SOURCE } from '../../shared/limits.ts'
import { replaceText, staticTexts, themes, withTheme } from './quick-design.ts'
import './quick-design.css'

type Props = {
  source: SourceFiles
  onChange: (files: SourceFiles) => void
  readonly: boolean
  disabled: boolean
  onPendingText?: (pending: boolean) => void
}

export function QuickDesign({ source, onChange, readonly, disabled, onPendingText }: Props) {
  const items = useMemo(() => staticTexts(source.html), [source.html])
  const [index, setIndex] = useState(0)
  const item = items[index] ?? items[0]
  const [draft, setDraft] = useState<{ item: typeof item, text: string }>()
  const text = draft && draft.item === item ? draft.text : item?.value ?? ''
  const pending = !!item && text !== item.value
  useEffect(() => {
    onPendingText?.(pending)
    return () => onPendingText?.(false)
  }, [pending, onPendingText])
  const active = themes.find(t => source.css.endsWith(t.css))
  const [error, setError] = useState('')
  function stage(change: Partial<SourceFiles>) {
    if (readonly || disabled) return
    const files = { ...source, ...change }
    if (files.html.length + files.css.length + files.js.length > MAX_SOURCE) {
      setError('暂存失败，三个文件合计不能超过 ' + MAX_SOURCE + ' 个字符。')
      return
    }
    setError('')
    onChange(files)
  }

  return <div className="quick-design">
    <fieldset disabled={readonly || disabled}>
      <legend>修改文字</legend>
      {item ? <>
        <select disabled={pending} aria-label="选择原文" value={item.start} onChange={e => {
          setIndex(e.currentTarget.selectedIndex)
          setDraft(undefined)
        }}>
          {items.map((entry,i) => <option key={entry.start} value={entry.start}>
            {i+1}. {entry.label} · {entry.value.slice(0,80)}
          </option>)}
        </select>
        <textarea aria-label="新文字" rows={3} value={text} maxLength={MAX_SOURCE}
          onChange={e => setDraft({ item, text:e.target.value })}/>
        <button className="primary" disabled={!text.trim() || text === item.value}
          onClick={() => stage({ html:replaceText(source.html, item, text) })}>暂存文字</button>
        {pending && <button className="tool" onClick={() => setDraft(undefined)}>取消文字修改</button>}
      </> : <p>没有找到可修改的静态文字。</p>}
      <p>{pending ? '文字尚未暂存，离开面板会丢失本次输入。' : '仅列出 HTML 静态文字。动态内容可在预览中点选追改。'}</p>
    </fieldset>
    <fieldset disabled={readonly || disabled}>
      <legend>页面主题</legend>
      <p>点击暂存配色、字体和控件圆角。保存版本后可在预览中查看效果。</p>
      <div className="qd-themes">
        {themes.map(theme => <button key={theme.name} aria-pressed={active === theme}
          style={{ background:theme.background, color:theme.accent, borderRadius:theme.radius, fontFamily:theme.font }}
          onClick={() => stage({ css:withTheme(source.css, theme) })}>
          <span aria-hidden="true">Aa</span>{theme.name}
        </button>)}
      </div>
      {active && <button className="tool" onClick={() => stage({ css:withTheme(source.css) })}>移除主题</button>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <p>{readonly ? '当前版本只读' : '暂存仅修改本地草稿。还原会放弃所有未保存的代码，保存版本会创建新版本。'}</p>
  </div>
}

export default QuickDesign
