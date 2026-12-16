import { useState } from 'react'
import { ArrowRight, Check, CircleAlert, CircleCheck, ListChecks, LoaderCircle, RotateCcw, X } from 'lucide-react'
import type { Observation, Report, Scenario } from '../../shared/checks.ts'
import type { Version } from '../../shared/contracts.ts'
import type { useChecks } from './useChecks.ts'

const names = {
  fill:'输入', select:'选择', click:'点击', visible:'确认可见', contains:'确认包含文字', checked:'确认已选中', value:'检查输入值',
}
const labels = {
  ok:'通过', blank:'未发现可见内容', runtime:'遇到脚本错误或受限资源',
  timeout:'等待超时，检查未完成', missing:'找不到可见元素', disabled:'操作目标不可用',
  mismatch:'实际结果与预期不符', storage:'试写超过容量', navigation:'页面跳转，检查中止',
}
const stamp = new Intl.DateTimeFormat('zh-CN', {
  month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false,
})
function good(item: Observation) { return item.result === 'ok' && item.overflow === false }
function problem(item: Observation) {
  return [item.result !== 'ok' ? (item.step ? '第 ' + item.step + ' 步' : '') + labels[item.result] : '',
    item.overflow ? '出现横向溢出' : ''].filter(Boolean).join('，')
}
export function reportLabel(report: Report | null) {
  if (!report) return '尚未检查'
  if (![report.desktop, report.mobile, ...(report.previous ? [report.previous] : [])].every(good)) return '检查有提醒'
  return report.desktop.step ? '交互检查通过' : '页面可见 · 交互未测'
}
function scenarioText(scenario: Scenario) {
  return scenario.steps.map(({ action, selector, value }, index) =>
    (index+1) + '. ' + names[action] + ' ' + selector + (value ? ' “' + value + '”' : '')).join('\n')
}
function details(version: Version) {
  const report = version.verification
  if (!report) return []
  return [
    { name:'桌面 1024 × 720', item:report.desktop, scenario:version.scenario },
    { name:'手机 360 × 780', item:report.mobile, scenario:version.scenario },
    ...(report.previous ? [{ name:'沿用上一版步骤 · 桌面', item:report.previous, scenario:version.previousScenario }] : []),
  ]
}
export function CheckNotice({ version, checks, open }: Pick<Props, 'version' | 'checks'> & { open: () => void }) {
  const [hidden, setHidden] = useState<string>()
  const failed = details(version).find(row => !good(row.item))
  const report = version.verification
  const key = checks.error || report?.runId || version.id
  if (hidden === key) return null
  const issue = !checks.pending && (checks.error || failed)
  const Icon = checks.pending ? LoaderCircle : issue ? CircleAlert : report && version.scenario ? CircleCheck : ListChecks
  const name = version.scenario?.name
  const result = checks.pending ? '正在检查桌面和手机' : checks.error ? '检查未保存' : failed ?
    (failed.name.startsWith('沿用') ? '上版操作' : failed.name.split(' ')[0]) + ' · ' + problem(failed.item)
    : !report ? '尚未检查' : name ? '交互检查通过' : '页面可见，请手动试用'
  return <div className={'check-notice' + (issue ? ' issue' : '')}>
    <button type="button" onClick={open} aria-label={'打开 v' + version.number + ' 检查记录'} title={result + (name ? ' · ' + name : '')}>
      <Icon size={15} className={checks.pending ? 'spin' : ''}/>
      <span role="status"><b>v{version.number} · {result}</b>{!issue && name && <span>试试「{name}」</span>}</span>
      <small>详情<ArrowRight size={13}/></small>
    </button>
    <button type="button" title="收起检查提示" onClick={() => setHidden(key)}><X size={14}/></button>
  </div>
}

function repairText(version: Version) {
  const examples = new Set<Scenario>()
  const problems = details(version).filter(row => !good(row.item)).map(row => {
    if (row.scenario) examples.add(row.scenario)
    return row.name + '，' + problem(row.item)
  })
  return ['请修复 v' + version.number + ' 的浏览器检查问题，保留现有功能、数据键和可用的交互。', ...problems,
    ...Array.from(examples, rule => '复现步骤「' + rule.name + '」\n' + scenarioText(rule)),
    '请确认预期行为，若问题来自测试步骤请同步修正。'].join('\n')
}
type Props = {
  version: Version, checks: ReturnType<typeof useChecks>, canRepair: boolean, suggest: (text: string) => void,
}

export function CheckPanel({ version, checks, canRepair, suggest }: Props) {
  const report = version.verification
  const rows = details(version)
  const attention = rows.filter(row => !good(row.item))
  const same = attention.length === 2 && !attention[1]?.name.startsWith('沿用') &&
    problem(attention[0]!.item) === problem(attention[1]!.item)
  const diagnosis = same ? '桌面和手机均在检查时出现问题，' + problem(attention[0]!.item)
    : attention.map(row => row.name + '，' + problem(row.item)).join('。')
  return <div className="check-panel">
    <div className="section-bar">
      <h2>版本 {version.number} 的检查记录</h2>
      <button className="tool" disabled={checks.pending} onClick={checks.run}>
        {checks.pending ? <LoaderCircle size={15} className="spin"/> : <RotateCcw size={15}/>}
        {checks.pending ? '检查中' : '重新检查'}
      </button>
    </div>
      {attention.length > 0 && <div className="repair-row">
        <b className="problem">{diagnosis}</b>
        <button className="primary" disabled={!canRepair || checks.pending} onClick={() => suggest(repairText(version))}>
          整理修复建议<ArrowRight size={15}/>
        </button>
        <small>{canRepair ? '先填入对话，确认发送后才会生成新版本。' : '回到当前版本并处理待保存的改动后可用。'}</small>
      </div>}
    <p>在空白数据副本中操作。试写只在检查时有效，不会改动项目记录或调用 AI。</p>
    {checks.error && <p className="problem" role="alert">{checks.error}</p>}
    <div className="result-row">
      <CircleCheck size={17}/><div><b>代码检查</b><p>已检查文件结构、资源引用与 JavaScript 语法。</p></div>
    </div>
    {checks.pending && !report && <div className="result-row" role="status"><LoaderCircle size={17} className="spin"/>正在打开页面并试用…</div>}
    {report && <>
      {rows.map(({ name, item, scenario }) => <div className={'result-row' + (good(item) ? '' : ' problem')} key={name}>
        {good(item) ? <CircleCheck size={17}/> : <CircleAlert size={17}/>}
        <div>
          <b>{name}</b>
          <p>{good(item) ? '页面可见，未发现横向溢出。' : problem(item)}</p>
          {scenario ? <details open={!good(item)}>
            <summary>{scenario.name} · {item.result === 'ok' ? scenario.steps.length + ' 步通过' : '查看步骤'}</summary>
            <ol>{scenario.steps.map(({ action, selector, value }, index) => <li key={index}>
              {index < item.step - (item.result === 'ok' ? 0 : 1) && <Check size={13}/>}
              {index + 1}. {names[action]} <code>{selector}</code> {value && '“' + value + '”'}
            </li>)}</ol>
          </details> : <p>没有可执行的交互步骤，请手动试用。</p>}
          {item.wrote && <small>观察到应用试写数据</small>}
        </div>
      </div>)}
      <p>浏览器检查于 {stamp.format(report.at)} 保存。仅覆盖列出的步骤，真实数据、刷新后的结果和其他设备仍需手动确认。</p>

    </>}
  </div>
}
