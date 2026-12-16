import { useState } from 'react'
import { CrossVersionCheck } from './CrossVersionCheck.tsx'
import type { Version, VersionInfo, Workspace } from '../../shared/contracts.ts'
import { api, explain } from './client.ts'
import './version-changes.css'

const files = ['html', 'css', 'js'] as const
const impacts = { html:'页面内容或结构', css:'外观或布局', js:'交互或数据处理' }

// Unicode mode matches only unpaired surrogates, including those split by slicing.
function wellFormed(value:string) {
  return value.replace(/[\uD800-\uDFFF]/gu, '\uFFFD')
}

function clip(value:string, limit = 320) {
  return value.length <= limit ? value : wellFormed(value.slice(0, limit)) + '…'
}

// Center the excerpt near the first difference even for single-line bundles.
function excerpt(text:string, offset:number) {
  if (offset === text.length) return '文件结束'
  const prefix = text.slice(0, offset)
  const line = 1 + (prefix.match(/\n/g)?.length ?? 0)
  const start = prefix.lastIndexOf('\n') + 1
  const left = Math.max(start, offset - 60)
  const end = text.indexOf('\n', offset)
  const content = text.slice(left, end < 0 ? undefined : end)
  return '第 ' + line + ' 行  ' + (left > start ? '…' : '') + clip(wellFormed(content), 200) +
    (text[offset] === '\n' ? '↵' : '')
}

function Difference({ before, after }: { before:string, after:string }) {
  let offset = 0
  while (offset < before.length && before[offset] === after[offset]) offset++
  return <>
    <pre>− {excerpt(before, offset)}</pre>
    <pre>+ {excerpt(after, offset)}</pre>
  </>
}

export function VersionChanges({ workspace, active, selected }: {
  workspace:Workspace, active:Version, selected:VersionInfo
}) {
  const [open, setOpen] = useState(false)
  const [version, setVersion] = useState<Version>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  async function read() {
    setLoading(true)
    setError('')
    try {
      setVersion(await api.version(workspace.project.id, selected.id))
    } catch (e) {
      setError(explain(e))
    } finally {
      setLoading(false)
    }
  }
  const changed = version ? files.filter(key => active.files[key] !== version.files[key]) : []
  return <>
    <button className="tool compare-open" aria-expanded={open} onClick={() => {
      setOpen(!open)
      if (!open && !version && !loading) void read()
    }}>{open ? '收起对比' : '与当前版对比'}</button>
    {open && <section className="version-changes" aria-label="版本对比">
      {[active, selected].map(v => {
        const job = workspace.jobs.find(item => item.id === v.id)
        return <div key={v.id}>
          <strong>{v === active ? '当前' : '所选'} v{v.number}</strong>
          <p>{clip(v.notes)}</p>
          <p>原始意图 · {job ? clip(job.instruction) : '暂无任务记录'}</p>
          {job?.kind === 'build' && job.status === 'complete' && job.plan?.trim() && <details>
            <summary>已批准方案</summary>
            <p tabIndex={0} style={{ maxHeight:'12em', overflowY:'auto', userSelect:'text' }}>{job.plan}</p>
          </details>}
        </div>
      })}
      {loading && <span role="status">正在读取版本…</span>}
      {error && <div role="alert">{error} <button className="tool" onClick={read}>重试</button></div>}
      {version && <>
        <strong>从 v{active.number} 恢复到 v{version.number}</strong>
        <p>{changed.length ? '可能影响' + changed.map(key => impacts[key]).join('、') + '。' : '三个文件内容相同。'}
          {!!active.contentAI !== !!version.contentAI && (version.contentAI ? '将允许申请 AI 生成。' : '将失去申请 AI 生成的能力。')}
          恢复只切换应用版本，已保存的数据会保留。旧版可能无法识别新字段，建议先导出数据并预览。</p>
        <details>
          <summary>代码变化 · {changed.length} / 3 个文件</summary>
          {files.map(key => <div key={key}>
            {key.toUpperCase()} · {changed.includes(key) ? '首处差异（− 当前 / + 所选）' : '未变化'}
            {changed.includes(key) && <Difference before={active.files[key]} after={version.files[key]}/>}
          </div>)}
        </details>
        <CrossVersionCheck key={version.id + active.id} source={version} current={active}/>
      </>}
    </section>}
  </>
}
