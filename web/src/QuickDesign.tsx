import { useMemo, useState } from 'react'
import type { SourceFiles } from '../../shared/contracts.ts'
import { MAX_SOURCE } from '../../shared/limits.ts'
import { replaceText, staticTexts, themes, withTheme } from './quick-design.ts'
export type TextDraft = { start:number, original:string, text:string }

type Props = {
  manual?: boolean
  source: SourceFiles
  onChange: (files: SourceFiles) => void
  readonly: boolean
  disabled: boolean
  textDraft: TextDraft | null
  updateText: (draft: TextDraft | null) => void
}

export function QuickDesign({ manual, source, onChange, readonly, disabled, textDraft, updateText }: Props) {
  const items = useMemo(() => staticTexts(source.html), [source.html])
  const restored = textDraft && items.findIndex(entry =>
    entry.start === textDraft.start && entry.value === textDraft.original)
  const [index, setIndex] = useState(0)
  const item = items[restored ?? index] ?? items[0]
  const text = textDraft?.text ?? item?.value ?? ''
  const pending = !!textDraft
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
    if (change.html !== undefined) {
      setIndex(restored ?? index)
      updateText(null)
    }
    onChange(files)
  }

  return <div className="quick-design">
    <fieldset disabled={readonly || disabled}>
      <legend>修改文字</legend>
      {restored === -1 ? <>
        <p>原文已变化，请复制草稿后取消文字修改。</p>
        <textarea aria-label="新文字" readOnly value={text}/>
      </> : item ? <>
        <select disabled={pending} aria-label="选择原文" value={item.start} onChange={e => {
          setIndex(e.currentTarget.selectedIndex)
        }}>
          {items.map((entry,i) => <option key={entry.start} value={entry.start}>
            {i+1}. {entry.label} · {entry.value.slice(0,80)}
          </option>)}
        </select>
        <textarea aria-label="新文字" rows={3} value={text} maxLength={MAX_SOURCE}
          onChange={e => {
            if (restored !== null) setIndex(restored)
            updateText(e.target.value === item.value ? null : {
              start:item.start, original:item.value, text:e.target.value,
            })
          }}/>
        <button className="primary" disabled={!text.trim() || text === item.value}
          onClick={() => stage({ html:replaceText(source.html, item, text) })}>暂存文字</button>
      </> : <p>没有找到可修改的静态文字。</p>}
      {pending && <button className="tool" onClick={() => {
        setIndex(restored === -1 ? 0 : restored ?? index)
        updateText(null)
        setError('')
      }}>取消文字修改</button>}
      <p>{manual
        ? pending ? '请先暂存文字，再保存版本。' : '这里只能改固定文字。动态内容可在应用中编辑，或切换到代码。'
        : pending ? '文字尚未暂存。请取消修改，或暂存并保存版本后再发送需求。' : '仅列出 HTML 静态文字。动态内容可在预览中点选追改。'}</p>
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
