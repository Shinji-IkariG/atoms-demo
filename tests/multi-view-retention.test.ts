import assert from 'node:assert/strict'
import test from 'node:test'
import { structureEvidence } from '../bridge/structure-audit.ts'

function audit(js: string) {
  return structureEvidence({
    html: '<nav><button>登记</button><button>看板</button></nav>' +
      '<section><form><input name="title"><button>保存</button></form><table id="rows"></table></section>' +
      '<section id="board"></section>',
    css: '', js,
  })
}

test('a preference read does not account for saved rows or the sample board', () => {
  const evidence = audit(`
    const theme = appStore.get('theme', 'light')
    const records = []
    form.onsubmit = () => {
      records.push(form.elements.title.value)
      appStore.set('private-key', records)
      rows.innerHTML = records.map(x => '<tr><td>' + x + '</td></tr>').join('')
    }
    const examples = [{title: 'fixed'}]
    board.innerHTML = examples.map(x => x.title).join('')
  `)
  assert.equal(evidence.retention.unmatchedWriteKeys, 1)
  assert.equal(evidence.retention.literalArrayRenders, 1)
  assert.ok(!JSON.stringify(evidence).includes('private-key'))
})

test('aliased and destructured calls can share a key across views', () => {
  const evidence = audit(`
    const {appStore: db} = window
    const store = db
    const {get: load, set: save} = store
    const key = 'rows'
    const records = load(key, [])
    const index = new Map()
    index.set('other', index.get('other'))
    form.onsubmit = () => {
      records.push(form.elements.title.value)
      save('rows', records)
      rows.textContent = records.join()
      board.innerHTML = records.map(x => x).join('')
    }
  `)
  assert.equal(evidence.effects.storeReads, 1)
  assert.equal(evidence.effects.storeWrites, 1)
  assert.equal(evidence.retention.unmatchedWriteKeys, 0)
  assert.equal(evidence.retention.literalArrayRenders, 0)
})

test('dynamic keys and incomplete scripts leave matching open for review', () => {
  for (const js of ["appStore.get(current()); appStore.set('rows', [])",
    "appStore.set(current(), [])", 'function broken(']) {
    assert.equal(audit(js).retention.unmatchedWriteKeys, null)
  }
})

test('temporary views and Map operations imply no persistence requirement', () => {
  const evidence = audit("const cache = new Map(); cache.set('a', 1); board.textContent = cache.get('a')")
  assert.equal(evidence.effects.storeWrites, 0)
  assert.equal(evidence.retention.unmatchedWriteKeys, 0)
})

test('a reassigned alias cannot use Map reads to match a previous store write', () => {
  const evidence = audit(`
    let db = window.appStore
    db.set('rows', [])
    db = new Map()
    db.get('rows')
  `)
  assert.equal(evidence.effects.storeReads, 0)
  assert.equal(evidence.retention.unmatchedWriteKeys, 1)
})

test('computed calls on the store leave restoration uncertain', () => {
  const evidence = audit("appStore[method]('rows'); appStore.set('rows', [])")
  assert.equal(evidence.retention.unmatchedWriteKeys, null)
})
