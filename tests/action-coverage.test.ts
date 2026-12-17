import assert from 'node:assert/strict'
import test from 'node:test'
import { structureEvidence } from '../bridge/structure-audit.ts'

function audit(html: string, js: string) {
  const hints = structureEvidence({ html, css: '', js })
  assert.deepEqual(hints.incomplete, [])
  return hints
}

const loans = '<nav><button id="list">借阅记录</button></nav><button id="renew">续借</button><output id="due"></output>'
const orders = '<select id="order"></select><button id="ship">发货</button><section id="queue"></section>'

test('working navigation does not mask an empty renewal handler', () => {
  const hints = audit(loans, 'list.onclick = () => showLoans(); renew.onclick = () => { /* pending */ }')
  assert.ok(hints.events.includes('click'))
  assert.equal(hints.effects.emptyListeners, 1)
})

test('single-page renewal with a direct update is not empty', () => {
  const hints = audit(loans, 'renew.onclick = () => { due.textContent = extend(currentLoan) }')
  assert.equal(hints.effects.emptyListeners, 0)
})

test('selecting an order does not implement dispatch through an empty handler', () => {
  const hints = audit(orders, 'order.onchange = loadOrder; ship["onclick"] = function () {}')
  assert.equal(hints.effects.emptyListeners, 1)
})

test('delegated dispatch updates dynamically rendered rows without an empty handler', () => {
  const hints = audit(orders, `
    document.onclick = event => {
      if (!event.target.closest('#ship')) return
      rows.find(row => row.id === order.value).sent = true
      queue.innerHTML = rows.map(renderRow).join('')
    }
  `)
  assert.equal(hints.effects.emptyListeners, 0)
  assert.ok(hints.possibleDomChanges.includes('innerHTML'))
})

test('parameter initialization can perform work even with an empty body', () => {
  const hints = audit(loans, 'renew.addEventListener("click", (event, result = extend(currentLoan)) => {})')
  assert.equal(hints.effects.emptyListeners, 0)
})

test('callbacks on plain options do not count as empty UI handlers', () => {
  const hints = audit(loans, 'options.once = () => {}; config.ondemand = () => {}; renew.onclick = renewLoan')
  assert.equal(hints.effects.emptyListeners, 0)
})

test('an empty submit handler counts even when initialization is non-empty', () => {
  const hints = audit(orders, 'window.onload = render; form.onsubmit = event => {}')
  assert.equal(hints.effects.emptyListeners, 1)
})
