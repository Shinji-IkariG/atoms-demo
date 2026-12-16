import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Pencil, X } from 'lucide-react'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { recall } from './client.ts'
import './revision-queue.css'

export interface Staged { id:string, after:string, instruction:string }
export const queueLimit = 5

export function loadQueue(key:string): Staged[] {
  const saved = recall<Staged | Staged[] | null>(key, null)
  const items = Array.isArray(saved) ? saved : saved ? [saved] : []
  return items.filter((item, i) => typeof item?.id === 'string' && typeof item.after === 'string' &&
    typeof item.instruction === 'string' && item.instruction.trim() && item.instruction.length <= MAX_PROMPT &&
    items.findIndex(other => other?.id === item.id) === i).slice(0, queueLimit)
}

type Props = { queue:Staged[], disabled:boolean, update:(next:Staged[]) => boolean }

export function RevisionQueue(props:Props) {
  return <ol className="revision-queue" aria-label="按顺序逐条确认发送">
    {props.queue.map((item, index) => <Revision key={item.id} {...props} item={item} index={index}/>)}
  </ol>
}

function Revision({ queue, disabled, update, item, index }:Props & { item:Staged, index:number }) {
  const edit = useRef<HTMLDialogElement>(null)
  const [editing, setEditing] = useState('')
  const [error, setError] = useState(false)
  function move(to:number) {
    const next = [...queue]
    next.splice(index, 1)
    next.splice(to, 0, item)
    update(next)
  }
  function save() {
    const instruction = editing.trim()
    if (instruction === item.instruction) return edit.current?.close()
    const next = { ...item, id:crypto.randomUUID(), instruction }
    if (!update(queue.map(entry => entry === item ? next : entry))) setError(true)
  }
  return <li>
    <span>{index + 1}</span>
    <button className="staged-message" aria-label="编辑待发送需求" disabled={disabled}
      onClick={() => { setEditing(item.instruction); setError(false); edit.current?.showModal() }}>
      <Pencil size={13}/><span>{item.instruction}</span>
    </button>
    {queue.length > 1 && <>
      <button className="icon" title="上移" disabled={disabled || !index} onClick={() => move(index - 1)}><ArrowUp size={14}/></button>
      <button className="icon" title="下移" disabled={disabled || index === queue.length - 1} onClick={() => move(index + 1)}><ArrowDown size={14}/></button>
    </>}
    <button className="icon" title="移除待发送需求" disabled={disabled}
      onClick={() => update(queue.filter(entry => entry !== item))}><X size={14}/></button>
    <dialog className="help staged-dialog" ref={edit} aria-label="修改待发送需求">
      <h2>修改待发送需求</h2>
      <textarea aria-label="待发送内容" value={editing} maxLength={MAX_PROMPT} onChange={e => setEditing(e.target.value)}/>
      <p>仅在本标签页暂存。确认发送后才会生成。</p>
      {error && <p role="alert">无法暂存修改，请先备份文字。</p>}
      <div className="editor-bar">
        <button className="tool" onClick={() => edit.current?.close()}>取消</button>
        <button className="primary" disabled={!editing.trim() || disabled} onClick={save}>保存修改</button>
      </div>
    </dialog>
  </li>
}
