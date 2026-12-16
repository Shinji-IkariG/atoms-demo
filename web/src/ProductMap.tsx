import type { Blueprint } from '../../shared/intent.ts'
import './product-map.css'

function ModuleText({ text }: { text: string }) {
  const label = text.match(/^([^：:\n]{1,24}[：:])(?=\s*\S)/)?.[1]
  return label ? <><strong>{label}</strong>{text.slice(label.length)}</> : text
}

export function ProductMap({ blueprint }: { blueprint: Blueprint }) {
  const { architecture, steps, checks } = blueprint
  if (!architecture) return null
  const { modules, flow } = architecture
  return <section className="product-map" aria-label="应用分区与协作路径">
    <h3>应用分区与协作路径</h3>
    <small>原方案参考，修改后以你的编辑为准。</small>
    <details open>
      <summary>分区与职责（{modules.length}）</summary>
      <ul>{modules.map((text, i) => <li key={i}><ModuleText text={text}/></li>)}</ul>
    </details>
    <div className="product-map-flow"><strong>数据流转</strong>{flow}</div>
    <details>
      <summary>亲手验收 · {steps.length} 步操作，{checks.length} 项核对</summary>
      <ol>{steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
      <strong>对照实际结果</strong>
      <ul>{checks.map((check, i) => <li key={i}>{check}</li>)}</ul>
    </details>
  </section>
}
