import assert from 'node:assert/strict'
import test from 'node:test'
import { verifiedRepair } from '../bridge/verified-repair.ts'
import type { Scenario } from '../shared/checks.ts'
import type { SourceFiles } from '../shared/contracts.ts'
import type { Architecture } from '../shared/intent.ts'

const manual: Architecture = {
  audience:'店主', modules:['登记候补'], flow:'登记后查看名单', recovery:'保留输入', ai:null,
}
const ai = { ...manual, ai:{ purpose:'起草脚本', input:'提纲', output:'草稿' } }
const scenario: Scenario = {
  name:'登记', steps:[
    { action:'fill', selector:'#item', value:'样例' },
    { action:'click', selector:'form > button[data-action="add"]', value:'' },
    { action:'contains', selector:'#records .entry', value:'样例' },
  ], reopen:{ input:'#item', target:'#records' },
}
const files: SourceFiles = {
  html:'<form><input id=item><button data-action="add">登记</button></form><section id="records"><p class="row entry"></p></section>',
  css:'button { color: teal }',
  js:`const key = 'queue', store = window.appStore
const rows = store['get'](key, [])
function save(next) { return store.set(key, next) }
function render() { return rows.length }`,
}
function patch(file: keyof SourceFiles, find: string, replace: string) {
  return JSON.stringify({ edits:[{ file, find, replace }] })
}
function rejected(raw: string, source = files, architecture: Architecture = manual) {
  assert.throws(() => verifiedRepair(source, raw, architecture, scenario), {
    name:'Error', message:'Invalid source repair',
  })
}

test('accepts local fixes without executing or mutating the draft', () => {
  const source = { ...files, js:files.js + '\nthrow Error("never run")' }
  const raw = patch('js', 'store.set(key', 'window.appStore.set("queue"')
  const result = verifiedRepair(source, raw, manual, scenario)
  assert.equal(result.js, source.js.replace('store.set(key', 'window.appStore.set("queue"'))
  assert.ok(source.js.includes('store.set(key'))
  const personal = { ...files, js:'' }
  assert.match(verifiedRepair(personal, patch('html','登记','记录'), manual, null).html, /记录/)
})

test('rejects invalid patches and revalidates all files with a fixed public error', () => {
  rejected('private example')
  rejected(patch('html','登记','<script>private</script>'))
  rejected(patch('css','teal','url(https://example.invalid/private)'))
  rejected(patch('js','rows.length','private('))
  rejected(patch('js','rows.length','window.appAI.generate({})'))
})

test('retains authorized generation and availability evidence for editable drafts', () => {
  const source = { ...files, js:files.js + `
async function draft(input, instruction) {
  if (window.appAI?.available) return await window.appAI.generate({instruction,input})
}` }
  rejected(patch('js','window.appAI.generate','fake'), source, ai)
  rejected(patch('js','window.appAI?.available','true /* window.appAI.available */'), source, ai)
  assert.ok(verifiedRepair(source, patch('html','登记','保存草稿'), ai, scenario))
})

test('preserves reads, writes and each known key independently', () => {
  rejected(patch('js',"'queue'", "'other'"))
  rejected(patch('js',"store['get'](key, [])", '[] /* appStore.get("queue") */'))
  rejected(patch('js','store.set(key, next)', '"appStore.set(key, next)"'))
  const shop = { ...files, js:files.js + "\nwindow.appStore.set('inventory', [])" }
  rejected(patch('js',"'inventory'", "'queue'"), shop)
})

test('retains unique static controls, descendant assertions and reopen targets', () => {
  rejected(patch('html','id=item','id=item2 title="#item"'))
  rejected(patch('html','登记','登记<input id=item>'))
  rejected(patch('html','data-action="add"', 'data-action="edit"'))
  rejected(patch('html','row entry','row'))
  const dynamic = { ...files, html:files.html.replace('row entry','row') }
  rejected(patch('html','id="records"','id="other"'), dynamic)
  assert.ok(verifiedRepair(dynamic, patch('html','id=item',"id = 'item'"), manual, scenario))
})

test('keeps distinct storage keys across client drafts and calendar follow-ups', () => {
  const workspace = {
    ...files,
    js:`const { get, set:write } = window.appStore
const drafts = get('drafts', [])
const calendar = get('calendar', [])
function schedule(clientId, draftId, date) {
  const draft = drafts.find(d => d.clientId === clientId && d.id === draftId)
  if (!draft) return false
  return write('calendar', [...calendar, { clientId, draftId, date }])
}
function saveDraft(next) { return write('drafts', next) }`,
  }
  rejected(patch('js', "write('calendar'", "write('drafts'"), workspace)
  const raw = patch('js', 'if (!draft)', 'if (!draft || !date)')
  assert.match(verifiedRepair(workspace, raw, manual, null).js, /!date/)
})
