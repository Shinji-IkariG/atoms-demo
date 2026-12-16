import assert from 'node:assert/strict'
import test from 'node:test'
import { verifiedRepair } from '../bridge/verified-repair.ts'
import type { Scenario } from '../shared/checks.ts'

const architecture = { audience:'访客', modules:['记录'], flow:'查看记录', recovery:'重新打开', ai:null }
const trial: Scenario = { name:'返回', steps:[
  { action:'click', selector:'#back', value:'' },
  { action:'visible', selector:'#list', value:'' },
] }
const buttons = '<button id="back" class="resume">返回</button><button id="more">更多</button>'
const moved = '<button id="back">返回</button><button id="more" class="resume">更多</button>'
const binding = 'document.querySelector(".resume").onclick = show'

function repair(replace:string, listener = binding, current:Scenario | null = trial, previous?:Scenario) {
  const files = {
    html:`<header><h1>记录</h1></header><main><nav>${buttons}</nav><section id="list"><p>暂无记录</p></section></main>`,
    css:'button { color: blue }',
    js:`function show() { document.querySelector('#list').textContent = window.appStore.get("items", "") }
function save(items) { window.appStore.set("items", items) }
${listener}`,
  }
  const raw = JSON.stringify({ edits:[{ file:'html', find:buttons, replace }] })
  return verifiedRepair(files, raw, architecture, current, previous)
}

test('HTML alone can redirect a current or previous scenario click', () => {
  assert.throws(() => repair(moved), /Invalid source repair/)
  assert.throws(() => repair(moved, binding, null, trial), /Invalid source repair/)
})

test('keep working direct and delegated clicks across markup changes', () => {
  assert.ok(repair(`<div>${buttons}</div>`))
  assert.ok(repair(`<div class="resume">${moved.replace(' class="resume"', '')}</div>`))
  assert.ok(repair(moved, `document.onclick = e => { if (e.target.id === 'back') show() }`))
  assert.ok(repair(moved, `document.querySelector('#back').onclick = show
document.querySelector('.resume').textContent = '继续'`))
  assert.ok(repair(moved, binding, { ...trial, steps:trial.steps.slice(1) }))
})
