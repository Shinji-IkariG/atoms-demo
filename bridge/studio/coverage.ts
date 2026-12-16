import { channelMismatch } from './channel-requirement.ts'
import { isDeepStrictEqual } from 'node:util'
import type { AgentBrief } from '../../shared/contracts.ts'
import type { Selection } from './selection.ts'
import { scopeClauses } from '../resolved-scope.ts'

// These tests can reject a candidate. They never grant a capability or select a product.
// Ignore alternatives in question text, implementation limits and stale context. The
// approved text and later explicit choices are the only evidence for new requirements.
const formats = {
  article:/文章|长文|专栏稿|博文/,
  graphic:/图文|图卡|配图卡片/,
  script:/脚本|口播稿/,
  video:/定时(?:文字)?分镜|播放分镜|分镜(?:动画|播放|预览|预演)|视频(?:预演|预览)|动态分镜/,
  campaign:/营销(?:行动)?计划|推广计划|活动策划案/,
  social:/社媒(?:短帖|短文)|社交(?:短帖|媒体帖文)/,
}
const markers = {
  ...formats,
  calendar:/日历|排期|改期|定时待办|周视图|本周(?:安排|日程)/,
  insights:/提及(?:率|情况|观察|记录|样本)|证据手记|手工记录回答/,
  topicsDesk:/选题库|问题库|选题管理|保存选题|管理选题/,
  ai:/应用内\s*ai\s*用途|ai\s*(?:草拟|起草|创作|生成|辅助写|撰写)|调用(?:模型|ai)|用\s*ai\s*(?:写|起草)/,
}
type Area = keyof typeof markers
const keys=Object.keys(markers) as Area[]
const excluded=/(?:不要|去(?:掉|除)|暂不|不再|取消掉|不含|撤回|删除|删掉|移除|无需|不用|排除|不保留|不需要|不做|禁止|不调用|不启用|关闭|禁用|停用)/

function status(choice:Selection,key:Area) {
  if(key==='topicsDesk')return choice.topicsDesk
  if(key==='calendar'||key==='insights'||key==='ai')return choice.studio[key]
  return choice.studio.formats.some(f=>f.id===key)
}

// The approved plan can also mention examples, declined alternatives and limits.
// Do not use them as evidence of work the user wants the editor to perform.
export function approvedWork(brief: AgentBrief) {
  const lines: string[] = []
  for (let line of (brief.plan ?? brief.instruction).normalize('NFKC').toLowerCase().split('\n')) {
    line = line.trim()
    if (/^(?:范围|数据|失败处理|使用者|发送字段|返回内容)\s*·/.test(line)) continue
    const split = line.lastIndexOf('?:')
    // “视频如何处理？：改为本地分镜” revises one answer, not the whole product.
    if (split >= 0) line = '已选 · ' + line.slice(split + 2)
    if (line) lines.push(line)
  }
  return lines.join('\n')
}

export function hasEditorialWorkflow(text: string) {
  // Multi-format production is the relevant signal. Generic words like
  // “工作台”, “客户” and “提示文案” occur in many unrelated applications.
  const distinct = Object.values(formats).filter(pattern => pattern.test(text)).length
  const multiple = distinct >= 2 || /(?:多种|多类|不同|多)(?:内容)?(?:体裁|文体|稿件|文案)|跨体裁/.test(text)
  return multiple && /创作|撰稿|起草|(?<!填)写|编辑|校对|定稿|审稿|审核|审定|排期|日历|内容(?:库|营销|运营)/.test(text)
}

function deletesRecord(value: string) {
  return /删除|删掉|移除|取消掉/.test(value) &&
    /草稿|稿件|单条|单篇|选中|已保存|批量|[某一这](?:个|条|篇)|支持|允许|可以|可删除/.test(value)
}

// Match actions on transactions, not industry nouns. Writing a script about
// refunds is supported; recording refunds and calculating commission is not.
const topic = /(?:写|创作|起草|编辑)(?:一[篇组份])?(?:关于|讲解|介绍|如何|科普).{0,30}?(?:文章|脚本|文案|图文)|(?:写|创作|起草|编辑).{0,12}?(?:对比|比较|趋势)(?:分析|类)?(?:文章|脚本|文案|图文)/g
const transactions = /(?:登记|录入|记下|核算|结算|计算|汇总|统计|关联).{0,10}(?:订单金额|退款金额|销售额|净收入|提成|佣金|利润|应收款)|(?:订单|销售|退款|收入|利润).{0,8}(?:结算|对账|分成|算提成)|(?:扣减|回补|扣除|扣|更新)库存|(?:报名|满员|候补).{0,8}(?:递补|进入候补)/
const comparison = /对比|比较|环比|同比|趋势|分组|维度/
const filtering = /筛选|过滤|检索|搜索/
const dates = /日期|时间|起止|区间|时段|本周|上周|本月/
const otherLists = /内容库|稿件|草稿|文章|脚本|更新时间|排期|日历|选题库/
const otherDimensions = /渠道|产品线|分组|标签|作者|负责人|地区|门店|字数|篇幅|按平台|(?:跨|各|不同)(?:客户|品牌|平台)/
const otherPeriods = /(?:自选|任[选意]|自定义|过去|最近|指定).{0,5}周|月度|季度|年度|上月|本月|按月|自然月|逐周|每周|同比|趋势|滚动/

function outsideStudio(clause:string, observations:boolean) {
  const value=clause.replace(topic,'')
  if (transactions.test(value)) return true
  if (/统计|汇总/.test(value) && (otherDimensions.test(value) || otherPeriods.test(value))) return true
  if (filtering.test(value)) {
    // The library can search text, format and status. Date ranges and source
    // search apply to manually recorded observations only, not every list.
    if ((dates.test(value) || /按来源/.test(value)) && (otherLists.test(value) || !observations)) return true
    if (otherDimensions.test(value)) return true
    const dimension=/(?:按|根据|依据)(.{1,16}?)(?:筛选|过滤|检索|搜索)/.exec(value)?.[1]
    if (dimension && !dates.test(dimension) && !/关键词|关键字|标题|正文|格式|体裁|状态|审核|来源|问题/.test(dimension)) return true
  }
  if (comparison.test(value)) {
    if (!observations || !/本周|上周|自然周|这周/.test(value) ||
        otherDimensions.test(value) || otherPeriods.test(value) ||
        /稿件|销售|阅读|播放|转化|互动|订单|收入|(?:按|各|不同)来源/.test(value)) return true
  }
  return false
}

// These operations cannot be expressed by any StudioConfig field. Skip the
// selection/repair turns rather than treating a record action as a module veto.
export function needsCodeEdit(brief: AgentBrief) {
  if (brief.current && !brief.plan && /^请按第 \d+ 版中我标记未达到的验收项修正应用。/m.test(brief.instruction)) return true
  const clauses:string[]=[]
  for (const {value,resets} of scopeClauses(approvedWork(brief))) {
    if (!brief.current && resets) clauses.length=0
    clauses.push(value)
  }
  const observations = clauses.some(value=>markers.insights.test(value) && !excluded.test(value))
  return clauses.some(value => {
    if (brief.current && /排序|倒序|升序|降序/.test(value) &&
        !/排序(?:方式)?(?:保持)?不变|(?:保持|保留)原(?:有)?(?:的)?排序/.test(value)) return true
    if (deletesRecord(value) && (/稿件|草稿/.test(value) ||
      Object.values(formats).some(pattern => pattern.test(value)))) return true
    return !excluded.test(value) && outsideStudio(value,observations)
  })
}

function* coverageClauses(text:string) {
  for (const {value,resets} of scopeClauses(text)) {
    for (const [i,part] of value.split(/(?=但保留|仍要|同时增加|改用|新增|删除掉)/).entries()) {
      yield {value:part.trim(), resets:resets && i===0}
    }
  }
}

export function coverageGaps(brief:AgentBrief, choice:Selection, previous?:Selection|null) {
  const expected=new Map<Area,boolean>()
  if (previous) for(const key of keys)expected.set(key,status(previous,key))
  const text=approvedWork(brief)
  for (const {value,resets} of coverageClauses(text)) {
    if (!value)continue
    if(/^处理方式\s*·\s*仅用本地逻辑/.test(value)) { expected.set('ai',false);continue }
    const found = keys.filter(k=>markers[k].test(value))
    if(/(?:不用|移除|关闭|禁用|不要|不(?:调用|需要|使用|启用|要))\s*(?:应用内\s*)?ai|(?:纯手工|纯手写|全部手写|全程手工|只(?:用)?本地逻辑)/.test(value)) expected.set('ai',false)
    if(!found.length)continue
    // Replacing the scope of a proposal must never implicitly clear existing
    // modules. An edit needs an explicit removal for each retired capability.
    if(!previous && resets) {
      for (const k of keys) if (k!=='ai') expected.delete(k)
    }
    const neg=excluded.exec(value)
    const record=deletesRecord(value)
    for(const k of found){
      const pos=value.search(markers[k])
      if(neg && neg.index<=pos){
        // “不要自动发布” or “不需要真实视频” is not a veto of local scheduling.
        if(/(?:自动|真实|后台|联网|外部|云端)/.test(value.slice(neg.index,pos)))continue
        if(record)continue
        expected.set(k,false)
      } else if (!previous || /新增|增加|追加|加入|保留|启用|加上|扩展|打开|恢复|支持|接入|补上|需要|提供|改为/.test(value)){
        expected.set(k,true)
      }
    }
  }
  if (!previous && !expected.has('ai') && /全(?:部|程)手写|手写(?:文章|稿件)|不使用模型|不使用\s*ai/.test(text))expected.set('ai',false)
  const conflicts:string[]=[]
  const wrongChannels=channelMismatch(text,choice.studio.channels)
  if(wrongChannels)conflicts.push('channels: respect the final approved channel list and exclusions')
  for(const [key,want] of expected){
    if(status(choice,key)!==want)conflicts.push((want?'missing:':'excluded:')+key)
  }
  if(previous && !wrongChannels && isDeepStrictEqual(previous,choice))conflicts.push('no-change')
  return conflicts
}
