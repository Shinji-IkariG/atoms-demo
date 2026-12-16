import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, CopyPlus, LoaderCircle, RotateCcw, X } from 'lucide-react'
import type { PreviewKey, TrialPreview, TrialSnapshot } from '../../shared/trials.ts'
import { MAX_DATA, MAX_PROMPT } from '../../shared/limits.ts'
import { api, explain, ProjectError, projectURL } from './client.ts'
import './trial.css'

type Props = { manual:boolean, example:PreviewKey, title:string, exit:()=>void, draft:string, append:(text:string)=>void }
type Decision = 'close' | 'copy' | 'brief' | 'transfer'

// Only the trial presentation changes. Keep the approved JavaScript untouched.
// Copying uses the server's original files without these temporary hints.
function trialSurface(key:PreviewKey, {files}:TrialPreview, manual:boolean) {
  if (key==='editorial') return {...files, html:files.html.replace(
    '在线资料保存在项目内，各版本共用。离线副本独立保存。',manual ? '当前为临时体验。可手写稿件，保存为项目后可继续编辑。' : '当前为临时体验。保存为项目后，可逐次确认使用 AI 起稿。')}
  if (key==='repair') return {...files, css:files.css+
    '\nform:has(#device) .scope { display:none }',html:files.html.replace(
    '在线项目数据跨版本共享，离线副本从空数据开始，在本机独立保存。','体验结束后不会保留工单。')}
  // Give visitors a real measurement to correct with AI off. No record is
  // written until the application's own review checkbox and save action.
  return {...files, html:files.html
    .replace('<section><h2><b>01</b> 随手记录', '<section hidden inert><h2><b>01</b> 随手记录')
    .replace('<b>02</b> 核对验收单', '核对验收单')
    .replace('提取草稿 · 可直接手写','试着把 306 改成 305，观察判定结果')
    .replace(/(<textarea id="draft"[^>]*>)(<\/textarea>)/,'$1溪月-18|306\n杉影-12|300\n松白-13|$2')
    .replace('在线时保存到当前工作区的项目，独立 HTML 在当前浏览器中按导出版本分别保存。',manual ? '当前使用示例草稿。可手填杯号和容量，核对后保存。' : '当前使用示例草稿。保存为项目后可开启 AI 提取。'),
    css:files.css+'\n.work {grid-template-columns:minmax(0,1fr)} .work>section[hidden]{display:none} .work #draft{min-height:84px;height:104px}'}
}

// The page keeps no trial data in storage. The isolated child only communicates
// through this port. It has no content grant, even if the example supports AI.
export function Trial(props:Props) {
  const [generation,setGeneration]=useState(0)
  return <TrialSession key={generation} {...props} reopen={()=>setGeneration(n=>n+1)}/>
}

function TrialSession({manual,example,title,exit,draft,append,reopen}:Props & {reopen:()=>void}) {
  const modal = useRef<HTMLDialogElement>(null)
  const channel = useRef<MessagePort | null>(null)
  const [preview,setPreview] = useState<TrialPreview>()
  const [attempt,retry] = useState(0)
  const [ready,setReady] = useState(false)
  const [failure,setFailure] = useState('')
  const [changed,setChanged] = useState(false)
  const [decision,setDecision] = useState<Decision>()
  const [pending,setPending] = useState(false)
  const [error,setError] = useState('')
  const [outdated,setOutdated] = useState(false)
  const snapshot = useRef<TrialSnapshot | null>(null)
  const copy = useRef<{id:string,trial:TrialSnapshot}|null>(null)
  const submitting = useRef(false)
  const leaving = useRef(false)
  const cancel = useRef<HTMLButtonElement>(null)
  const previous = useRef<HTMLElement|null>(null)
  const escape = useRef<()=>void>(()=>{})

  useLayoutEffect(()=>{
    const dialog=modal.current!
    dialog.showModal()
    return ()=>{dialog.close();channel.current?.close();channel.current=null}
  },[])
  useEffect(()=>{
    let active=true
    void api.previewExample(example).then(data=>{
      if (!active) return
      snapshot.current={revision:data.revision,values:data.values}
      setPreview(data)
    },err=>{ if (active) setFailure(explain(err)) })
    return ()=>{active=false}
  },[attempt,example])
  useEffect(()=>{
    if (ready || failure) return
    const timeout=setTimeout(()=>setFailure('体验加载较慢，请重新打开。'),14000)
    return ()=>clearTimeout(timeout)
  },[ready,failure,attempt])
  useEffect(()=>{
    if (!changed) return
    const warn=(event:BeforeUnloadEvent)=>{
      if (!leaving.current) { event.preventDefault();event.returnValue=true }
    }
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[changed])

  function ask(action:Decision) {
    if (submitting.current) return
    if (action==='close' && !changed) return exit()
    previous.current=document.activeElement as HTMLElement|null
    setError('')
    setDecision(action)
  }
  function dismiss() {
    if (submitting.current) return
    if (!decision) return ask('close')
    if (decision==='copy' && error && copy.current) {
      setDecision('close')
      setError('')
      return
    }
    if (decision==='close' && copy.current) {
      setDecision('copy')
      setError('可先查看保存结果，再决定是否重试。')
      return
    }
    setDecision(undefined)
    setError('')
  }
  useLayoutEffect(()=>{escape.current=dismiss})
  useLayoutEffect(()=>{
    if (decision) cancel.current?.focus()
    else previous.current?.focus()
  },[decision,outdated])

  function mount(frame:HTMLIFrameElement) {
    if (!preview || channel.current || !frame.contentWindow) {
      channel.current?.close()
      setFailure('体验页面发生跳转，请关闭后重新打开。')
      return
    }
    const {port1,port2}=new MessageChannel()
    channel.current=port1
    port1.onmessage=(event)=>{
      const msg=event.data
      if (!msg || event.target!==channel.current || typeof msg!=='object') return
      if (msg.type==='ready') setReady(true)
      if (msg.type==='escape') escape.current()
      if (msg.type==='form-edited') setChanged(true)
      if (msg.type==='runtime-error') setFailure('应用遇到错误，请关闭后重新打开。')
      if (msg.type==='storage-full' || msg.type==='storage-protected')
        setFailure('这次更改未能保存。请关闭后重新打开。')
      if (msg.type!=='save') return
      try {
        if (!msg.values || Array.isArray(msg.values) || typeof msg.values!=='object' ||
          new TextEncoder().encode(JSON.stringify(msg.values)).length>MAX_DATA) throw Error()
        snapshot.current={revision:preview.revision,values:msg.values}
        setChanged(true)
      } catch {setFailure('体验记录无法保存，请关闭后重新打开。')}
    }
    frame.contentWindow.postMessage({
      type:'mount', files:trialSurface(example,preview,manual), values:preview.values,
      inspect:false, contentAI:false, contentGrant:false,
    },'*',[port2])
  }

  function download() {
    const blob=new Blob([JSON.stringify({key:example,...snapshot.current},null,2)],{type:'application/json'})
    const link=document.createElement('a')
    link.href=URL.createObjectURL(blob)
    link.download=example+'-trial.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }

  async function keep(checkOnly=false) {
    if (outdated || !snapshot.current || submitting.current || (!copy.current && (!ready || failure))) return
    submitting.current=true
    setPending(true)
    try {
      // Never use a new id for an uncertain reply. An accepted copy remains
      // recoverable even if the browser lost the original POST response.
      const request=copy.current ??= {id:crypto.randomUUID(),trial:snapshot.current}
      const result=checkOnly
        ? (await api.list()).find(project=>project.id===request.id)
        : await api.fromExample(request.id,example,request.trial)
      if (!result || result.id!==request.id) {
        setError('暂未找到项目，保存可能仍在进行。')
        setPending(false)
        submitting.current=false
        return
      }
      leaving.current=true
      location.assign(projectURL(result.id))
    } catch (err) {
      leaving.current=false
      submitting.current=false
      if (!checkOnly && err instanceof ProjectError && err.code==='CONFLICT') {
        copy.current=null
        setError('')
        setOutdated(true)
        setChanged(true)
      } else setError(explain(err))
      setPending(false)
    }
  }
  function transfer(prompt:string) {
    exit()
    append(prompt)
  }
  const locked = !!decision
  const duplicate=!!preview && draft.includes(preview.prompt)
  const fits=!!preview && (duplicate || draft.length + (draft && !draft.endsWith('\n') ? 1 : 0) + preview.prompt.length <= MAX_PROMPT)
  return <dialog ref={modal} className="live-trial" aria-label={title+'体验'} onCancel={e=>{e.preventDefault();dismiss()}}>
    <div className="trial-area" inert={locked}>
      <header>
        <span>体验</span><strong>{title}</strong>
        <button className="link trial-brief" disabled={!preview} onClick={()=>ask('brief')}>需求与方案</button>
        <button className="icon" aria-label="关闭体验" onClick={()=>ask('close')}><X size={19}/></button>
      </header>
      <div className="trial-body">
        {preview && <iframe title="体验应用" src="/sandbox" referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-forms" onLoad={e=>mount(e.currentTarget)}/>}
        {failure ? <div className="trial-loading" role="alert">
          {failure}{!preview && <button className="link" onClick={()=>{setFailure('');retry(n=>n+1)}}><RotateCcw size={15}/>重试</button>}
        </div> : !ready && <div className="trial-loading" role="status"><LoaderCircle size={18} className="spin"/>载入应用…</div>}
      </div>
      <footer>
        <p>临时数据 · AI 已关闭<span>{manual?'。保存为项目后，可继续手动操作。':example==='repair'?'。保存为项目后，可继续修改应用。':'。保存为项目后可逐次确认使用 AI。'}</span></p>
        <button className="primary" disabled={!ready || !!failure} onClick={()=>ask('copy')}>
          <CopyPlus size={16}/>{outdated?'处理版本冲突':'保存为项目'}
        </button>
      </footer>
    </div>
    {decision && <div className="trial-shade">
      {decision==='brief' && preview ? <section className="trial-design" role="region" aria-labelledby="trial-brief-heading">
        <h2 id="trial-brief-heading">需求与方案</h2>
        {manual && example !== 'repair' && <p>以下是原始需求与方案。当前工作区仅支持手动操作，应用内 AI 未启用。</p>}
        <blockquote>{preview.prompt}</blockquote>
        <h3>使用流程</h3>
        <ol>{preview.plan.steps.map((step,index)=><li key={index}>{step}</li>)}</ol>
        <details><summary>验收要点 · {preview.plan.checks.length} 项</summary>
          <ul>{preview.plan.checks.map((check,index)=><li key={index}>{check}</li>)}</ul>
        </details>
        <p>{!fits?'当前草稿剩余字数不足，可以先复制上面的需求。':changed?
          '填入后将结束体验，临时操作不会保留。只填入文字，不会发起生成。':
          '只将需求填入首页，你可以先改写。不会复制数据或发起生成。'}</p>
        <div>
          <button ref={cancel} className="tool" onClick={dismiss}>返回体验</button>
          <button className="primary" disabled={!fits} onClick={()=>changed ? setDecision('transfer') : transfer(preview.prompt)}>
            {duplicate?'回到已有需求':draft?'追加到首页草稿':'填入首页'}
          </button>
        </div>
      </section> : decision==='transfer' && preview ? <section role="alertdialog" aria-labelledby="trial-transfer" aria-describedby="trial-loss">
        <h2 id="trial-transfer">{duplicate?'结束体验并回到已有需求？':'结束体验并填入首页？'}</h2>
        <p id="trial-loss">回到首页会丢弃本次体验的记录和输入。{duplicate?'首页已有这段需求，不会重复添加。':'只带入需求文字，不会发起生成。'}</p>
        <div className="trial-transfer-actions">
          <button ref={cancel} className="tool" onClick={dismiss}>继续体验</button>
          {!failure && ready && <button className="primary" onClick={()=>setDecision('copy')}>{outdated?'处理版本冲突':'保存为项目'}</button>}
          <button className="tool" onClick={()=>transfer(preview.prompt)}>{duplicate?'放弃并返回首页':'放弃并填入首页'}</button>
        </div>
      </section> : decision==='copy' && outdated ? <section role="alertdialog" aria-labelledby="trial-upgrade">
        <h2 id="trial-upgrade">示例版本已更新或记录不匹配</h2>
        <p>旧版记录无法继续提交。可先下载临时 JSON，文件只包含示例标识、版本和已保存的记录。重新打开会丢弃本次操作，不会自动导入记录。</p>
        <div>
          <button ref={cancel} className="tool" onClick={dismiss}>返回体验</button>
          <button className="tool" onClick={download}>下载临时 JSON</button>
          <button className="primary" onClick={reopen}>重新打开最新版</button>
        </div>
      </section> : <section role="alertdialog" aria-labelledby="trial-question">
        <h2 id="trial-question">{decision==='copy'?(error?'保存结果未确认':'创建自己的项目？'):'结束这次体验？'}</h2>
        {decision==='close' ? <p>{copy.current
          ? '项目可能已创建。关闭只会丢弃本次临时内容，不会撤销保存。可刷新首页，在项目列表中查找。'
          : '关闭后会丢弃这次操作，不会影响已有项目。'}</p>
          : error ? <p>项目可能已创建。查看结果只会查询项目列表。重试会使用上次提交的记录，不会覆盖后续修改。</p>
          : <p>副本会保留示例数据和你已保存的记录。未提交的输入不会带入。{manual?'保存后仍仅支持手动操作。':'创建不调用 AI。'}</p>}
        {error && !pending && <p role="alert" className="error">{error}</p>}
        <div>
          <button ref={cancel} className="tool" disabled={pending} onClick={dismiss}>{copy.current && decision==='close'?'返回保存':error?'结束体验':'继续体验'}</button>
          {copy.current && !pending && <button className="tool" onClick={()=>keep(true)}>查看保存结果</button>}
          {decision==='copy' ? <button className="primary" disabled={pending} onClick={()=>keep()}>
            {pending?<LoaderCircle className="spin" size={16}/>:<ArrowUpRight size={16}/>}
            {pending?'处理中…':error?'重试创建':'创建并打开'}
          </button> : <button className="primary" disabled={pending} onClick={exit}>{copy.current?'关闭体验':'放弃并关闭'}</button>}
        </div>
      </section>}
    </div>}
  </dialog>
}
