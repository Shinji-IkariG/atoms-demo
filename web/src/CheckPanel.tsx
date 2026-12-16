import { useContext, useId, useState } from 'react'
import { ArrowRight, Check, CircleAlert, CircleCheck, ListChecks, LoaderCircle, RotateCcw, X } from 'lucide-react'
import type { Observation, Report, Scenario } from '../../shared/checks.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import type { Version } from '../../shared/contracts.ts'
import { GenerationContext } from './GenerationContext.ts'
import type { useChecks } from './useChecks.ts'

const names = {
  fill:'输入', select:'选择', click:'点击', visible:'确认可见', contains:'确认包含文字', checked:'确认已选中', value:'检查输入值',
}
const labels = {
  ok:'通过', blank:'未发现可见内容', runtime:'遇到脚本错误或受限资源',
  timeout:'等待超时，检查未完成', missing:'找不到可见元素', disabled:'操作目标不可用',
  mismatch:'实际结果与预期不符或未观察到预期变化，交互待确认', storage:'试写超过容量', navigation:'页面跳转，检查中止',
}
const stamp = new Intl.DateTimeFormat('zh-CN', {
  month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false,
})
const reopenNotes = {
  ok:'新副本读取并显示了试写记录。',
  'not-written':'页面显示了输入内容，等待期间保存的数据里却没有找到试写记录。',
  'not-read':'写入成功，重开后的检查时间内未观察到应用读取试写记录。',
  'not-retained':'重开后应用读取了试写记录，随后清空或覆盖了原键中的试写内容。记录可能已迁移，请再次重开核对。',
  'not-visible':'重开后应用读到了记录，指定位置未显示试写文字或文字很快消失。',
  inconclusive:'未完成重开验证。请手动保存一条记录，再刷新预览核对。',
}
const readback = (report?: Report | null) => report?.checker === 2 ? report.reopen : null
function reopenIssue(report?: Report | null) {
  const outcome = readback(report)
  return outcome && outcome !== 'ok' && outcome !== 'inconclusive' ? reopenNotes[outcome] : ''
}
function good(item: Observation) { return item.result === 'ok' && item.overflow === false }
function problem(item: Observation) {
  return [item.result !== 'ok' ? (item.step ? '第 ' + item.step + ' 步' : '') + labels[item.result] : '',
    item.overflow ? '出现横向溢出' : ''].filter(Boolean).join('，')
}
export function reportLabel(report: Report | null) {
  if (!report) return '尚未检查'
  if (reopenIssue(report)) return '检查有提醒'
  if (![report.desktop, report.mobile, ...(report.previous ? [report.previous] : [])].every(good)) return '检查有提醒'
  if (readback(report) === 'inconclusive') return '所列步骤通过 · 重开待确认'
  if (readback(report) === 'ok') return '所列步骤与重开通过'
  if (report.desktop.step) return '所列步骤通过 · 未验证重开'
  return report.previous ? '仅回归上版步骤 · 本版交互未测' : '页面可见 · 交互未测'
}
export function CheckScope({ report }: { report: Report | null }) {
  const repeat = readback(report)
  const label = reportLabel(report)
  const warning = reopenIssue(report)
  const summary = useId()
  const scope = useId()
  return <p role="group" aria-labelledby={summary} aria-describedby={scope}>
    <b id={summary} className={label === '检查有提醒' || repeat === 'inconclusive' ? 'problem' : undefined}>
      {report ? '最近自动检查 · ' + label : '暂无浏览器检查记录'}
      {report && !repeat && (!report.desktop.step || label === '检查有提醒') && ' · 未验证重开'}
      {label === '检查有提醒' && repeat === 'ok' && ' · 重开通过'}
      {label === '检查有提醒' && repeat === 'inconclusive' && ' · 重开待确认'}
      {warning && ' · 重开有提醒'}
    </b>
    <span id={scope}>
      {repeat === 'inconclusive' && '。请手动保存后刷新预览核对。'}
      {warning && '。' + warning}
      <br/>浏览器只检查页面显示和列出的操作，未核对真实数据。需求是否满足，请逐项人工验收。
    </span>
  </p>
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
  // Editor keys this notice by version. Completing a check must not reopen it.
  const [hidden, setHidden] = useState(false)
  if (hidden) return null
  const failed = details(version).find(row => !good(row.item))
  const report = version.verification
  const issue = !checks.pending && (checks.error || failed || reopenIssue(report) || readback(report) === 'inconclusive')
  const Icon = checks.pending ? LoaderCircle : issue ? CircleAlert : report && version.scenario ? CircleCheck : ListChecks
  const name = version.scenario?.name
  const result = checks.pending ? '正在检查桌面和手机' : checks.error ? '检查未保存' : failed ?
    (failed.name.startsWith('沿用') ? '上版操作' : failed.name.split(' ')[0]) + ' · ' + problem(failed.item)
    : reopenIssue(report) ? '重开检查有提醒' : !report ? '尚未检查' : name || report.previous ? reportLabel(report) : '页面可见，请手动试用'
  return <div className={'check-notice' + (issue ? ' issue' : '')}>
    <button type="button" onClick={open} aria-label={'打开 v' + version.number + ' 检查记录'} title={result + (name ? ' · ' + name : '')}>
      <Icon size={15} className={checks.pending ? 'spin' : ''}/>
      <span role="status"><b>v{version.number} · {result}</b>{!issue && name && <span>试试「{name}」</span>}</span>
      <small>详情<ArrowRight size={13}/></small>
    </button>
    <button type="button" title="收起检查提示" onClick={() => setHidden(true)}><X size={14}/></button>
  </div>
}

function repairText(version: Version) {
  const examples = new Set<Scenario>()
  const failures = details(version).filter(row => !good(row.item))
  const problems = failures.map(row => {
    if (row.scenario) examples.add(row.scenario)
    return row.name + '，' + problem(row.item)
  })
  const warning = reopenIssue(version.verification)
  if (warning && version.scenario) {
    examples.add(version.scenario)
    problems.push('用临时记录重开应用。' + warning + ' 查验位置 ' + version.scenario.reopen?.target)
  }
  const draft = ['请修复 v' + version.number + ' 的浏览器检查问题，保留现有功能、数据键和可用的交互。', ...problems,
    ...Array.from(examples, rule => '复现步骤「' + rule.name + '」\n' + scenarioText(rule)),
    '请确认预期行为，若步骤只验证输入回显或静态内容，请改为检查操作产生的结果。'].join('\n')
  const finalMismatch = failures.some(({ item, scenario }) =>
    item.result === 'mismatch' && item.step === scenario?.steps.length)
  const advice = '请核对预期结果是否在最后一次操作前已出现，若业务正确，请移除检查步骤中无关的末尾跳转或验证该操作带来的实际变化，保留已保存的记录，不要放宽断言。'
  return finalMismatch && draft.length + advice.length <= MAX_PROMPT ? draft + advice : draft
}
type Props = {
  version: Version, checks: ReturnType<typeof useChecks>, canRepair: boolean, suggest?: (text: string) => void,
}

export function CheckPanel({ version, checks, canRepair, suggest }: Props) {
  const report = version.verification
  const unavailable = useContext(GenerationContext) === 'unavailable'
  const rows = details(version)
  const attention = rows.filter(row => !good(row.item))
  const same = attention.length === 2 && !attention[1]?.name.startsWith('沿用') &&
    problem(attention[0]!.item) === problem(attention[1]!.item)
  const repeat = readback(report)
  const repeatWarning = reopenIssue(report)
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
    <CheckScope report={report}/>
      {(attention.length > 0 || !!repeatWarning) && <div className="repair-row">
        <b className="problem">{[diagnosis,repeatWarning].filter(Boolean).join('。')}</b>
        {suggest ? <>
          <button className="primary" disabled={!canRepair || checks.pending} onClick={() => suggest(repairText(version))}>
            整理修复建议<ArrowRight size={15}/>
          </button>
          <small>{canRepair ? '先填入对话，确认发送后才会生成新版本。' : '回到当前版本并处理待保存的改动后可用。'}</small>
        </> : <details className="manual-repair">
          <summary>查看修复建议</summary>
          <p>{repairText(version)}</p>
          <small>在当前版本里手动修改代码，保存新版后再检查。</small>
        </details>}
      </div>}
    {version.number > 1 && version.scenario && !version.previousScenario && version.notes &&
      <p><b>本版说明</b>　{version.notes}</p>}
    {version.contentAI && !suggest && <p><b>应用内 AI 未启用</b>。请手动验证可用操作。</p>}
    {version.contentAI && suggest && unavailable && <p><b>当前工作区无法调用应用内 AI</b>。自动检查仅覆盖离线操作。可在对话中要求改为手动输入。</p>}
    {version.contentAI && suggest && !unavailable && <p><b>应用内 AI 未实测</b>。自动检查不会使用模型，历史预览也不会调用模型。请仅在该版本生效时，在其预览中手动验证应用内 AI。</p>}
    <p>自动检查只覆盖离线行为。在空白数据副本中操作。试写只在检查时有效，不会改动项目记录或调用 AI。</p>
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
              {item.result !== 'ok' && index + 1 === item.step && <strong className="problem">此步未通过 · </strong>}
              {index + 1}. {names[action]} <code>{selector}</code> {value && '“' + value + '”'}
            </li>)}</ol>
          </details> : <p>没有可执行的交互步骤，请手动试用。</p>}
          {item.wrote && <small>观察到应用试写数据</small>}
        </div>
      </div>)}
      <div className={'result-row' + (repeatWarning || repeat === 'inconclusive' ? ' problem' : '')}>
        {repeatWarning || repeat === 'inconclusive' ? <CircleAlert size={17}/> : repeat === 'ok' ? <CircleCheck size={17}/> : <ListChecks size={17}/>}
        <div>
          <b>重开验证 · 桌面</b>
          <p>{repeat ? reopenNotes[repeat] : '未覆盖。如需保存数据，请手动保存后刷新预览核对。'}</p>
          {repeat && <small>另用随机文字尝试操作，再把试写数据交给一个新副本核对。未写入项目数据库。</small>}
        </div>
      </div>
      <p>浏览器检查于 {stamp.format(report.at)} 保存。只覆盖列出的步骤，真实记录、服务器保存与其他设备仍需手动确认。</p>

    </>}
  </div>
}
