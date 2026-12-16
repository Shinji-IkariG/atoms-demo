import { useState } from 'react'
import { recall, remember } from './client.ts'
import { requestFix } from './approved-criteria.ts'

type Props = {
  manual:boolean, scope:string, number:number, items:string[], suggest?:(value:string)=>boolean
}
const states = ['待核对','已达到','未达到','范围已调整'] as const
type Choice = typeof states[number]

export function ApprovedCriteria({manual,scope,number,items,suggest}:Props) {
  const key='approved-'+scope
  const [marks,setMarks]=useState<Choice[]>(()=>{
    const prior=recall<unknown>(key,null)
    return items.map((_,i)=>Array.isArray(prior) && states.includes(prior[i]) ? prior[i] : states[0])
  })
  const [saved,setSaved]=useState(true)
  const [inserted,setInserted]=useState(false)
  const missing=items.flatMap((item,i)=>marks[i]==='未达到' ? [`原方案第 ${i+1} 项：${item}`] : [])
  const passed=marks.flatMap((mark,i)=>mark==='已达到' ? [i+1] : [])
  function change(i:number, value:string) {
    const choice=states.find(item=>item===value)
    if(!choice)return
    const next=marks.map((old,j)=>i===j?choice:old)
    setMarks(next)
    setInserted(false)
    setSaved(remember(key,next))
  }
  return <section className="approved-criteria" aria-label="核对已批准方案">
    <h3>原方案验收 · {items.length} 项</h3>
    <p>取自本版实际提交的正文。若答案或补充意见已改变范围，以最后的决定为准。</p>
    <ol>{items.map((line,i)=><li key={i}>
      <span>{line}</span>
      <select aria-label={'原方案第 ' + (i+1) + ' 项核对结果'} value={marks[i]}
        onChange={e=>change(i,e.target.value)}>
        {states.map(value=><option key={value}>{value}</option>)}
      </select>
    </li>)}</ol>
    <p>标记只留在本标签页。浏览器自动检查不会替你勾选。</p>
    {!saved && <p role="alert">无法保存标记，离开后可能丢失。</p>}
    {missing.length>0 && (suggest ? <>
      <button type="button" className="tool" onClick={()=>{
        const preserve=passed.length ? `\n请保持原方案第 ${passed.join('、')} 项已通过的流程不变。` : ''
        const ok=suggest(requestFix(number,missing)+preserve)
        setInserted(ok!==false)
      }}>将 {missing.length} 项差距带到对话</button>
      <p role="status">{inserted ? '已带入输入框，尚未发送。可以补充实际操作和结果。' : '只追加未达到项到草稿，并提醒保留已有数据和其他流程。确认发送后才开始修改。'}</p>
    </> : manual ? <p>请对照未达到的项目手动修改，保存新版后再核对。</p> : <p>请在当前生效版本完成或退出正在进行的操作，再从此处发起追改。</p>)}
  </section>
}
