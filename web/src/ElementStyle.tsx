import { useLayoutEffect, useRef, useState } from 'react'
import type { Selection } from './Preview.tsx'
import './element-style.css'

type Props = {
  selection: Selection
  disabled: boolean
  onPreview: (css: string) => void
  onApply: (css: string) => boolean
}

// Keep in sync with Preview.validSelection and shared/sandbox.html.
const tags = new Set('body main header footer nav aside section article div span p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table thead tbody tfoot tr th td form fieldset legend label button input select option textarea a img svg canvas video audio figure figcaption details summary dialog strong em b i small time code pre output progress hr br'.split(' '))
function validSelection({ selector, tag }: Selection) {
  if (typeof selector !== 'string' || selector.length > 260 || typeof tag !== 'string') return false
  let leaf = ''
  for (const step of selector.split(' > ')) {
    if (/^:nth-child\([1-9]\d{0,4}\)$/.test(step)) {
      leaf = 'element'
    } else {
      const match = /^([a-z][a-z0-9]*)(?::nth-of-type\([1-9]\d{0,4}\))?$/.exec(step)
      if (!match?.[1] || !tags.has(match[1])) return false
      leaf = match[1]
    }
  }
  return tag === leaf
}

const controls = [
  { label: '圆角', property: 'border-radius', options: [
    ['0px', '0px'], ['8px', '8px'], ['12px', '12px'], ['20px', '20px'],
  ] },
  { label: '底色', property: 'background-color', options: [
    ['白', '#ffffff'], ['浅蓝', '#e1efff'], ['浅黄', '#fff2c2'], ['浅绿', '#daf6e6'],
  ] },
  { label: '文字', property: 'color', options: [
    ['墨黑', '#20212b'], ['深蓝', '#174ba5'], ['深绿', '#116345'], ['白', '#ffffff'],
  ] },
  { label: '阴影', property: 'box-shadow', options: [
    ['无', 'none'], ['轻柔', '0 2px 8px #1515341a'], ['明显', '0 6px 18px #15153433'],
  ] },
] as const

type Choices = Partial<Record<typeof controls[number]['property'], string>>

function rule(selector: string, choices: Choices) {
  const lines = controls.flatMap(({ property, options }) => {
    const option = options.find(([, value]) => value === choices[property])
    return option ? [`  ${property}: ${option[1]} !important;`] : []
  })
  return lines.length ? `${selector} {\n${lines.join('\n')}\n}` : ''
}

export function ElementStyle(props: Props) {
  if (!validSelection(props.selection)) return null
  return <StylePanel key={props.selection.selector + String(props.disabled)} {...props}/>
}

function StylePanel({ selection, disabled, onPreview, onApply }: Props) {
  const [choices, setChoices] = useState<Choices | null>(null)
  const preview = useRef(onPreview)
  useLayoutEffect(() => { preview.current = onPreview }, [onPreview])
  useLayoutEffect(() => () => preview.current(''), [])

  function update(next: Choices | null) {
    setChoices(next)
    onPreview(next ? rule(selection.selector, next) : '')
  }

  const css = choices && rule(selection.selector, choices)
  return <section className="element-style" aria-label="元素样式">
    <div className="element-style-head">
      <code>&lt;{selection.tag}&gt;</code>
      {choices ? <button type="button" onClick={() => update(null)}>取消样式</button>
        : <button type="button" disabled={disabled} onClick={() => setChoices({})}>微调样式</button>}
    </div>
    {choices && <>
      {controls.map(({ label, property, options }) =>
        <div className="element-style-row" role="group" aria-label={label} key={property}>
          <span>{label}</span>
          {options.map(([name, value]) => {
            const selected = choices[property] === value
            const color = property === 'color' || property === 'background-color'
            return <button type="button" key={name} aria-pressed={selected}
              aria-label={color ? label + name : name} title={color ? name : undefined}
              onClick={() => update({ ...choices, [property]: selected ? undefined : value })}>
              {color ? <span className="element-style-dot" style={{ backgroundColor: value }}/> : name}
            </button>
          })}
        </div>)}
      <small>按页面位置应用样式。动态列表换序后，这个位置可能显示另一条内容。</small>
      <div className="element-style-actions">
        <button type="button" disabled={!css} onClick={() => update({})}>重置</button>
        <button type="button" disabled={!css} onClick={() => {
          if (css) {
            if (onApply(css)) update(null)
          }
        }}>暂存到代码</button>
      </div>
    </>}
  </section>
}
