import { createHash } from 'node:crypto'
import { previewKeys } from '../shared/trials.ts'
import type { PreviewKey, TrialPreview, TrialSnapshot } from '../shared/trials.ts'
import { verifiedExamples } from './verified-examples.ts'
import { conflict } from './problem.ts'

// A trial is read-only on the server until the visitor explicitly keeps it.
// These fictional records never enter a new build, model prompt or empty copy.
const roots = {editorial:'editorialWorkspace1', repair:'repairDesk', cups:'cups'}
const sum = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
function revision(key: PreviewKey) {
  return sum([key, verifiedExamples[key].result.files])
}
export function copySignature(key: string, trial?: TrialSnapshot) {
  if (!trial) return { example:key }
  const name = previewKeys.find(value => value === key)
  const keys = Object.keys(trial.values)
  if (!name || trial.revision !== revision(name) || keys.length !== 1 || keys[0] !== roots[name]) {
    throw conflict('体验应用已更新或记录不匹配，请重新打开体验。')
  }
  return { example:key, trial:sum([trial.revision, trial.values]) }
}

export function previewExample(key: PreviewKey, day?: string): TrialPreview {
  const {prompt, result} = verifiedExamples[key]
  const {steps,checks} = result.blueprint
  const common = {title:result.title, files:result.files, revision:revision(key), prompt, plan:{steps,checks}}
  if (key === 'cups') return {...common, values:{cups:[
    {id:'青瓷-16', ml:295, status:'合格'}, {id:'雪松-21', ml:305, status:'合格'},
    {id:'岩白-08', ml:306, status:'不合格'}, {id:'月桂-04', ml:null, status:'缺测'},
  ]}}

  const now = Date.now()
  // Align the sample with the viewer's local date, even on a week boundary.
  // UTC date arithmetic avoids shifts across daylight-saving transitions.
  const anchor = day ? Date.parse(day+'T00:00:00Z') : now
  const date = (days:number) => new Date(anchor + days * 86400000).toISOString().slice(0,10)
  if (key === 'repair') {
    const created = date(-1) + ' 14:10', assigned = date(-1) + ' 14:25', updated = date(-1) + ' 16:32'
    const base = {created, assigned, updated, rounds:[]}
    return {...common, values:{repairDesk:{
      seq:4, workers:[{id:'w1', name:'林师傅'}, {id:'w2', name:'齐师傅'}],
      orders:[
        {id:'s4', number:4, created, updated:created, rounds:[], device:'西厅投影幕', fault:'收起时卡在一半，活动前需复查。', worker:'', status:0},
        {...base, id:'s3', number:3, device:'阅览室推车', fault:'前轮转动不顺。', worker:'w2', status:1},
        {...base, id:'s2', number:2, device:'共享工坊储物柜', fault:'柜门无法合拢。', worker:'w1', status:3,
          rounds:[{id:'r2', submitted:updated, result:'已校正铰链，请试开关柜门。'}]},
        {...base, id:'s1', number:1, device:'茶水间置物架', fault:'层板不平。', worker:'w1', status:2,
          rounds:[{id:'r1', submitted:date(-1)+' 16:00', result:'已重新固定层板。', decision:'return', reviewed:updated, reason:'右侧仍有轻微晃动。'}]},
      ],
    }}}
  }

  const brandId = 'b1', topicId = 't1'
  const question = '第一次参加蓝晒工坊，要准备什么？'
  const facts = '周六下午在河畔工作室，体验 90 分钟。每场 12 席，纸张和工具由工作室提供。'
  const script = [
    '镜头 1｜3秒｜画面：叶片落在浅色纸上｜口播：带两片喜欢的叶子。',
    '镜头 2｜4秒｜画面：阳光下的工作台｜口播：纸和工具，河畔工作室都准备好了。',
    '镜头 3｜4秒｜画面：蓝色纸面浮现叶脉｜口播：周六下午，用九十分钟留住一片蓝。',
  ].join('\n')
  const title = '用一片叶子，留下周末的蓝'
  const updated = now - 900000
  const ref = {brandId, topicId, updated, brief:question}
  return {...common, values:{editorialWorkspace1:{
    active:brandId,
    brands:[
      {id:brandId, name:'河畔蓝晒社', facts, audience:'第一次体验手作的城市青年', voice:'克制、亲切，给出具体准备清单。', updated},
      {id:'b2', name:'林下读书会', facts:'每月第一个周日共读短篇小说。', audience:'附近居民', voice:'像朋友写的短信', updated},
    ],
    topics:[
      {id:topicId, brandId, question, intent:'活动前准备', evidence:'示例活动须知 · 材料清单',
        answer:'带两片喜欢的叶子即可。纸张、工具由工作室提供。', updated},
      {id:'t2', brandId, question:'周末能完成一件作品吗？', intent:'时间安排', evidence:'示例活动须知 · 场次',
        answer:'每场体验 90 分钟，安排在周六下午。', updated},
    ],
    docs:[
      {...ref, id:'d1', title, channel:'微信视频号', format:'script', text:script, status:'approved'},
      {...ref, id:'d2', title:'蓝晒新手的第一场体验', format:'article', text:'两片喜欢的叶子，就是你要带来的全部材料。\n\n'+facts+'\n\n想把哪片叶子的脉络留在纸上？出发前，挑一片让你想起这个季节的吧。', status:'approved'},
      {...ref, id:'d3', title:'出发前的三张提示卡', format:'graphic', text:'带上两片叶子\n纸张和工具由工作室提供\n周六下午，给自己留出 90 分钟', status:'draft'},
      {...ref, id:'d4', title:'河畔工作室 · 预告片', parentId:'d1', format:'video', text:script, status:'draft'},
    ],
    tasks:[{id:'p1', docId:'d1', brandId, title, channel:'微信视频号', format:'script', text:script, status:'planned',
      at:date(0)+'T18:30', channel:'微信视频号', updated}],
    signals:[
      {id:'a1', brandId, question, source:'示例问答 A', date:date(0), mentioned:true, note:'河畔蓝晒社会提供纸张和工具，只需带两片叶子。'},
      {id:'a2', brandId, question, source:'示例问答 B', date:date(0), mentioned:false, note:'回答只建议准备植物叶片，未列出工作室。'},
      {id:'a3', brandId, question:'活动要留出多长时间？', source:'示例问答 B', date:date(0), mentioned:true, note:'河畔蓝晒社的体验共 90 分钟。'},
      {id:'a4', brandId, question:'每场共多少人？', source:'示例问答 A', date:date(0), mentioned:true, note:'河畔蓝晒社每场 12 席。'},
      {id:'a5', brandId, question, source:'示例问答 A', date:date(-7), mentioned:false, note:'给了材料清单，未提及具体机构。'},
      {id:'a6', brandId, question, source:'示例问答 B', date:date(-7), mentioned:true, note:'建议到河畔蓝晒社体验。'},
      {id:'a7', brandId, question:'每场共多少人？', source:'示例问答 A', date:date(-7), mentioned:false, note:'未说明人数，也没有提供机构。'},
      {id:'a8', brandId, question:'活动要留出多长时间？', source:'示例问答 B', date:date(-7), mentioned:false, note:'只建议提前咨询。'},
    ],
  }}}
}
