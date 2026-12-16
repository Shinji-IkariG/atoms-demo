import { useLayoutEffect, useMemo, useState } from 'react'
import { defaultTreeAdapter, html as markup, parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import { MAX_SOURCE } from '../../shared/limits.ts'
import type { Selection } from './Preview.tsx'
import { replaceText, staticTexts } from './quick-design.ts'
import './literal-edit.css'

type Props = {
  selection: Selection
  html: string
  disabled: boolean
  onEditing: (open:boolean) => void
  onApply: (html: string) => void
}

// Only named HTML steps emitted by the sandbox can identify a source element.
const tags = new Set('main header footer nav aside section article div span p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table thead tbody tfoot tr th td form fieldset legend label button input select option textarea a img canvas video audio figure figcaption details summary dialog strong em b i small time code pre output progress hr br'.split(' '))

function selectedText(html: string, selector: string, tag: string) {
  if (selector.length > 260 || !selector.startsWith('body > ')) return
  const body = defaultTreeAdapter.createElement('body', markup.NS.HTML, [])
  const fragment = parseFragment(body, html, { sourceCodeLocationInfo: true })
  let parent: DefaultTreeAdapterMap['element'] | DefaultTreeAdapterMap['documentFragment'] = fragment
  for (const step of selector.split(' > ').slice(1)) {
    const match = /^([a-z][a-z0-9]*)(?::nth-of-type\(([1-9]\d{0,4})\))?$/.exec(step)
    if (!match?.[1] || !tags.has(match[1])) return
    const siblings: DefaultTreeAdapterMap['element'][] = parent.childNodes
      .filter(defaultTreeAdapter.isElementNode).filter(node => node.tagName === match[1])
    // The sandbox omits the index exactly when the element is unique.
    if (match[2] ? siblings.length < 2 : siblings.length !== 1) return
    const child = siblings[Number(match[2] ?? 1) - 1]
    if (!child || child.namespaceURI !== markup.NS.HTML) return
    parent = child
  }
  if (!('tagName' in parent) || parent.tagName !== tag || parent.childNodes.length !== 1) return
  const text = parent.childNodes[0]
  if (!text || !defaultTreeAdapter.isTextNode(text)) return
  const loc = text.sourceCodeLocation
  const element = parent.sourceCodeLocation
  if (!loc || !element?.startTag || loc.startOffset < element.startTag.endOffset ||
      loc.endOffset > (element.endTag?.startOffset ?? element.endOffset)) return

  // Join by exact source offsets, including staticTexts' literal whitespace rules.
  const raw = html.slice(loc.startOffset, loc.endOffset)
  const start = loc.endOffset - raw.trimStart().length
  const end = loc.startOffset + raw.trimEnd().length
  const items = staticTexts(html).filter(item => item.start === start && item.end === end)
  return items.length === 1 ? items[0] : undefined
}

export function LiteralEdit({ selection: { selector, tag }, html, disabled, onEditing, onApply }: Props) {
  const item = useMemo(() => selectedText(html, selector, tag), [html, selector, tag])
  const [draft, setDraft] = useState<{ item: typeof item, value: string } | null>(null)
  const open = !!draft && draft.item === item
  useLayoutEffect(() => {
    onEditing(open)
    return () => onEditing(false)
  }, [onEditing, open])
  if (!item) return null
  const value = draft?.item === item ? draft.value : null
  const next = value !== null && value.trim() && value !== item.value ? replaceText(html, item, value) : null
  const tooLong = !!next && next.length > MAX_SOURCE

  return <div className="literal-edit">
    {value === null
      ? <button type="button" disabled={disabled} onClick={() => setDraft({ item, value: item.value })}>修改这段文字</button>
      : <>
        <span>仅修改 HTML 原文，动态内容以运行时为准。切换选择、修改代码或离开会丢失未暂存的输入。</span>
        <textarea aria-label="所选静态文字" rows={2} autoFocus disabled={disabled} value={value}
          onChange={event => setDraft({ item, value: event.target.value })} />
        {tooLong && <span role="alert">替换后 HTML 过长，请缩短文字。</span>}
        <div>
          <button type="button" disabled={disabled || !next || tooLong} onClick={() => {
            if (!next || disabled || tooLong) return
            setDraft(null)
            onApply(next)
          }}>暂存文字到代码</button>
          <button type="button" onClick={() => setDraft(null)}>取消</button>
        </div>
      </>}
  </div>
}
