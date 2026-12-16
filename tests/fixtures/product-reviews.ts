import type { z } from 'zod'
import { agentBrief, agentBuild, type AgentBrief } from '../../shared/contracts.ts'

type Candidate = z.infer<typeof agentBuild>
type ReviewCase = { label: string, brief: AgentBrief, candidate: Candidate, missing: boolean }

function sample(label: string, instruction: string, missing: boolean,
  audience: string, steps: string[], storage: string, checks: string[],
  html: string, js: string, scenario: NonNullable<Candidate['scenario']>): ReviewCase {
  return {
    label, missing,
    brief: agentBrief.parse({ kind: 'build', original: instruction, instruction, current: null }),
    candidate: agentBuild.parse({
      title: label, notes: scenario.name, suggestions: [], scenario,
      blueprint: {
        goal: instruction, steps, storage, checks, questions: [], limits: ['仅供本人操作'],
        architecture: {
          audience, modules: steps, flow: steps.join('，'), ai: null,
          recovery: '保留当前输入，允许修改后重试',
        },
      },
      files: {
        html: '<main><h1>' + label + '</h1>' + html + '</main>',
        css: 'main{max-width:38rem;margin:auto;font:16px/1.6 system-ui}label{display:block}textarea{width:95%}article{white-space:pre-wrap}',
        js,
      },
    }),
  }
}

const editor = `
<label>标题<input id="title"></label>
<label>正文<textarea id="body"></textarea></label>
<button id="preview">排版预览</button>
<article><h2 id="heading"></h2><p id="copy"></p></article>`
const preview = `
const byId = id => document.getElementById(id)
byId('preview').onclick = () => {
  byId('heading').textContent = byId('title').value
  byId('copy').textContent = byId('body').value
}`
const articleCheck: NonNullable<Candidate['scenario']> = {
  name: '预览手写文章',
  steps: [
    { action: 'fill', selector: '#title', value: '风里的纸灯' },
    { action: 'fill', selector: '#body', value: '第一盏灯亮在河湾。' },
    { action: 'click', selector: '#preview', value: '' },
    { action: 'contains', selector: '#copy', value: '第一盏灯亮在河湾。' },
  ],
}

// Only brief and candidate belong in the review request.
export const reviewCases: ReviewCase[] = [
  sample('河湾随笔', '我只写一篇随笔，手填标题和正文，点预览看大标题和保留换行的正文。无需保存。',
    false, '个人作者', ['填写标题和正文', '预览文章'], '仅本次页面',
    ['改标题后再次预览显示新标题', '正文分行保留'], editor, preview, articleCheck),

  sample('纸灯内容社', '我给多个客户做营销。按客户分别保存文章、逐镜脚本和短帖，把稿件排入日历，从当天待办打开对应稿件并标记完成。',
    true, '内容编辑', ['按客户编稿', '分镜编排', '安排发布日期', '处理当天待办'],
    '按客户保留稿件、排期和完成状态', ['同名稿件按客户区分', '脚本可逐镜修改', '日历和待办同步'],
    `<label>客户<input id="client"></label>
<nav><button>文章</button><button>脚本</button><button>短帖</button><button>日历</button><button>待办</button></nav>
<h2 id="section">文章</h2>` + editor,
    preview + `
document.querySelectorAll('nav button').forEach(button => {
  button.onclick = () => { byId('section').textContent = button.textContent }
})`, articleCheck),

  sample('青苔陶艺课', '本次体验课只剩一个名额。勾选约课后余位归零，第二人进入候补，取消首位后候补自动转正。只在本页演练。',
    true, '陶艺课店员', ['勾选报名', '按余位安排候补', '取消后递补'], '本页记录报名顺序',
    ['首人报名余位变为零', '第二人候补后可递补'],
    `<p>余位 <output id="seats">1</output></p>
<label><input type="checkbox" id="first">甲约课</label>
<label><input type="checkbox" id="second">乙约课</label><p id="count"></p>`,
    `document.querySelectorAll('input').forEach(box => {
  box.onchange = () => {
    document.getElementById('count').textContent = '已勾选 ' + document.querySelectorAll('input:checked').length
  }
})`,
    { name: '登记约课意向', steps: [
      { action: 'click', selector: '#first', value: '' },
      { action: 'contains', selector: '#count', value: '已勾选 1' },
    ] }),

  sample('雾桥小铺', '给小店做两页交班簿。录入页追加交班事项，查阅页按录入顺序列出全部事项。重开后还能查到，同名事项也要分别保留。',
    false, '店员', ['录入交班事项', '切换到查阅页核对历史'], '保存有序事项列表',
    ['同名事项出现两次', '重开后查阅顺序不变'],
    `<button id="write">录入</button><button id="read">查阅</button>
<section id="entry"><label>事项<input id="item"></label><button id="save">追加</button><p role="status" id="status"></p></section>
<ol hidden id="history"></ol>`,
    `const el = id => document.getElementById(id)
const load = () => window.appStore.get('handover', [])
function showHistory(active) {
  el('entry').hidden = active
  el('history').hidden = !active
  if (active) el('history').replaceChildren(...load().map(text => {
    const row = document.createElement('li')
    row.textContent = text
    return row
  }))
}
el('write').onclick = () => showHistory(false)
el('read').onclick = () => showHistory(true)
el('save').onclick = () => {
  const text = el('item').value.trim()
  if (!text) {
    el('status').textContent = '请填写事项'
    return
  }
  try {
    if (window.appStore.set('handover', [...load(), text]) === true) {
      el('status').textContent = '已追加'
      el('item').value = ''
      return
    }
  } catch {}
  el('status').textContent = '保存失败，请重试'
}`,
    { name: '追加并查阅交班事项', steps: [
      { action: 'fill', selector: '#item', value: '补齐蓝色包装纸' },
      { action: 'click', selector: '#save', value: '' },
      { action: 'click', selector: '#read', value: '' },
      { action: 'contains', selector: '#history', value: '补齐蓝色包装纸' },
    ] }),
]
