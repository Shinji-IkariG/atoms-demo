import type { Blueprint } from '../../shared/intent.ts'
import './product-map.css'

function moduleLabel(text:string) {
  return text.match(/^([^：:\n]{1,24}[：:])(?=\s*\S)/)?.[1]
}

function ModuleText({ text }: { text: string }) {
  const label = moduleLabel(text)
  return label ? <><strong>{label}</strong>{text.slice(label.length)}</> : text
}

export function ProductMap({ blueprint }: { blueprint: Blueprint }) {
  const { architecture, steps, checks } = blueprint
  if (!architecture) return null
  const { modules, flow } = architecture
  const names = modules.map(text => moduleLabel(text)?.slice(0,-1) ?? text)
  const wide = typeof window === 'undefined' || window.matchMedia('(min-width: 820px)').matches
  return <section className="product-map" aria-label="应用分区与协作路径">
    <details open={wide}>
      <summary title="原方案参考，修改后以你的编辑为准。">分区与职责（{modules.length}）
        <span className="product-map-digest">{names.join(' · ')}</span>
      </summary>
      <ul className="product-map-modules">{modules.map((text, i) => <li key={i}><ModuleText text={text}/></li>)}</ul>
      <div className="product-map-flow"><strong>数据流转</strong>{flow}</div>
    </details>
    <details>
      <summary>亲手验收 · {steps.length} 步操作，{checks.length} 项核对</summary>
      <ol>{steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
      <strong>对照实际结果</strong>
      <ul>{checks.map((check, i) => <li key={i}>{check}</li>)}</ul>
    </details>
  </section>
}
