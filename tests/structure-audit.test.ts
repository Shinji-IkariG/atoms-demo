import assert from 'node:assert/strict'
import test from 'node:test'
import { structureEvidence } from '../bridge/structure-audit.ts'

function audit(html: string, js = '') {
  return structureEvidence({ html, css: '', js })
}

test('article prose, comments and call-shaped strings are not interactions', () => {
  const hints = audit('<article>客户、稿件、脚本、日历和待办</article><!-- <form> -->',
    '// window.appAI.generate()\nconst example = "appStore.set()"')
  assert.equal(hints.html.articles, 1)
  assert.equal(hints.html.forms, 0)
  assert.deepEqual(hints.calls, [])
  assert.deepEqual(hints.possibleDomChanges, [])
  assert.equal(hints.effects.storeWrites + hints.effects.aiRequests, 0)
})

test('static shop navigation and possible placeholder actions remain separate from DOM changes', () => {
  const hints = audit('<nav><a href="#">库存</a><a href="#orders">订单</a></nav><button disabled>退款</button>',
    'button.addEventListener("click", () => {}); other.onclick = () => alert("稍后开放")')
  assert.equal(hints.html.navigation, 1)
  assert.deepEqual(hints.html.controls, ['库存', '订单', '退款'])
  assert.equal(hints.html.possiblePlaceholders, 2)
  assert.equal(hints.effects.emptyListeners, 1)
  assert.equal(hints.effects.alerts, 1)
  assert.deepEqual(hints.possibleDomChanges, [])
})

test('dynamic client workspaces expose candidate templates, events and call sites separately', () => {
  const hints = audit('<main id="root"></main>', [
    'const views = { drafts: "<form><textarea name=draft></textarea></form>",',
    'calendar: "<section><button>添加待办</button></section>" }',
    'function render(view) { root.innerHTML = `<nav><button>稿件</button><button>日历</button></nav>${views[view]}` }',
    'root.addEventListener("click", e => render(e.target.dataset.view))',
    'root.onsubmit = async () => window.appStore.set("draft", await window.appAI.generate(input))',
    'render(window.appStore["get"]("view"))',
  ].join('\n'))
  assert.deepEqual(hints.incomplete, [])
  assert.equal(hints.html.navigation, 0)
  assert.equal(hints.possibleTemplates.navigation, 1)
  assert.equal(hints.possibleTemplates.forms, 1)
  assert.deepEqual(hints.possibleTemplates.fieldNames, ['draft'])
  assert.deepEqual(hints.events.sort(), ['click', 'submit'])
  assert.deepEqual(hints.possibleDomChanges, ['innerHTML'])
  assert.equal(hints.effects.storeReads, 1)
  assert.equal(hints.effects.storeWrites, 1)
  assert.equal(hints.effects.aiRequests, 1)
  assert.ok(hints.calls.includes('render'))
})

test('single waitlist form needs no navigation and input values stay out of samples', () => {
  const hints = audit('<form><input name="nickname" value="fictional-value"><button>登记</button></form>',
    'form.addEventListener("submit", save)')
  assert.equal(hints.html.navigation, 0)
  assert.equal(hints.html.fields, 1)
  assert.deepEqual(hints.html.fieldNames, ['nickname'])
  assert.ok(!JSON.stringify(hints).includes('fictional-value'))
})

test('personal tool scripts are never run and unreachable calls remain unverified', () => {
  const hints = audit('', 'throw Error("never run"); if(false) list.append(document.createElement("li"))')
  assert.deepEqual(hints.incomplete, [])
  assert.ok(hints.possibleDomChanges.includes('append'))
  assert.match(hints.scope, /unverified/)
  const broken = audit('<button>计时</button>', 'function broken(')
  assert.deepEqual(broken.incomplete, ['js'])
  assert.equal(broken.html.buttons, 1)
})

test('limits samples and template parsing without dropping later store clues', () => {
  const hints = audit(Array.from({ length: 100 }, (_, i) => '<button>' + i + 'x'.repeat(100) + '</button>').join(''),
    'const huge = "<section>' + 'z'.repeat(33000) + '</section>"; appStore.set("a", 1)')
  assert.equal(hints.html.buttons, 100)
  assert.equal(hints.html.controls.length, 10)
  assert.ok(hints.html.controls.every(label => label.length <= 48))
  assert.equal(hints.templatesLimited, true)
  assert.equal(hints.effects.storeWrites, 1)
  assert.ok(JSON.stringify(hints).length < 2000)
})
