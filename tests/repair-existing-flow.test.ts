import assert from 'node:assert/strict'
import test from 'node:test'
import { verifiedRepair } from '../bridge/verified-repair.ts'
import type { Scenario } from '../shared/checks.ts'

const architecture = { audience:'访客', modules:['记录'], flow:'查看记录', recovery:'重新打开', ai:null }
const previous: Scenario = { name:'返回', steps:[
  { action:'click', selector:'#back', value:'' },
  { action:'visible', selector:'#list', value:'' },
] }
const binding = "document.getElementById('back').onclick = show"
const files = {
  html:'<nav><button id="back" type="button">返回</button><button id="more">更多</button></nav><section id="list"></section>',
  css:'button { color: blue }',
  js:`const { ['get']:read, "set":write } = window.appStore
function show() { document.querySelector('#list').textContent = read('items', '') }
function save(value) { write('items', value) }
document.querySelector('#more').addEventListener('click', show)
${binding}`,
}
function repair(find:string, replace:string, trial:Scenario | null = previous) {
  const raw = JSON.stringify({ edits:[{ file:'js', find, replace }] })
  return verifiedRepair(files, raw, architecture, null, trial)
}

test('a second button cannot stand in for a declared click even when the old markup survives', () => {
  for (const replacement of ['', '/* ' + binding + ' */', binding.replace('back','more'), binding.replace('show','null')]) {
    assert.throws(() => repair(binding, replacement), /Invalid source repair/)
  }
  assert.ok(repair(binding, '', null))
})

test('allow renamed callbacks, alternate selectors and delegated clicks', () => {
  assert.ok(repair(binding, `const resume = show
const control = document.querySelector('button#back')
control.addEventListener('click', resume)`))
  assert.ok(repair(binding, "document.querySelector('nav').onclick = e => { if (e.target.id === 'back') show() }"))
  assert.ok(repair(binding, "document.onclick = e => { if (e.target.id === 'back') show() }"))
})

test('quoted and computed store destructuring preserve each direction across alias changes', () => {
  for (const method of ['read','write']) {
    assert.throws(() => repair(method + "('items'", method + "('other'"), /Invalid source repair/)
  }
  assert.ok(repair("read('items'", "window.appStore.get('items'"))
})
