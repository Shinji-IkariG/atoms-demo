import { useContext, useId } from 'react'
import { GenerationContext } from './GenerationContext.ts'

export function ManualOnly({ checked, disabled, update }: {
  checked?:boolean, disabled:boolean, update:(change:{ manualOnly:boolean }) => void
}) {
  const hint = useId()
  if (useContext(GenerationContext) !== 'local') return null
  return <div className="manual-only">
    <label>
      <input type="checkbox" checked={checked === true} disabled={disabled} aria-describedby={hint}
        onChange={event => update({ manualOnly:event.target.checked })}/>
      只用本地逻辑，不启用应用内 AI
    </label>
    <span id={hint}>构建仍用 Codex 额度。重拟后请重新勾选。</span>
  </div>
}
