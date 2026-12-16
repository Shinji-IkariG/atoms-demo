import assert from 'node:assert/strict'
import test from 'node:test'
import { revisionActions } from '../bridge/revision-actions.ts'
import { createProduct } from '../bridge/product.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const html = '<button id="save">保存</button>'
const js = 'document.querySelector("#save").onclick = save'
const before = { html, js }
const compare = (html: string, js = '') => revisionActions(before, { files: { html, js } })

test('one hint per missing unique control, including possible ID changes', () => {
  for (const replacement of ['', '<button id="submit">保存</button>', '<input id="save">']) {
    assert.deepEqual(compare(replacement), [{ id: 'save', label: '保存', missing: 'unique static button' }])
  }
  assert.equal(compare(html.replace('保存', '确认'), js), undefined)
  for (const original of [html + html, '<!--' + html + '-->', '<template>' + html + '</template>', '<input id="save">']) {
    assert.equal(revisionActions({ html: original, js }, { files: { html: '', js: '' } }), undefined)
  }
})

test('compare direct bindings independently of syntax and ignore data fields', () => {
  const alias = "const btn = document.getElementById('save'); btn.addEventListener('click', save)"
  assert.equal(compare(html, alias), undefined)
  const data = 'const row = { onclick: "save" }; row.onclick = save; //' + js
  assert.equal(revisionActions({ html, js: data }, { files: { html, js: '' } }), undefined)
  const shadow = "const row = document.querySelector('#save'); rows.forEach(row => row.onclick = save)"
  assert.equal(revisionActions({ html, js: shadow }, { files: { html, js: '' } }), undefined)
  for (const code of ['', data, "document.addEventListener('click', dispatch)"]) {
    assert.deepEqual(compare(html, code), [{ id: 'save', label: '保存', missing: 'direct click binding' }])
  }
  assert.equal(compare(html, '('), undefined)
})

test('dynamic markup cannot prove static presence and evidence is bounded', () => {
  const dynamic = 'root.innerHTML = ' + JSON.stringify(html)
  assert.equal(compare('', dynamic)?.length, 1)
  assert.equal(revisionActions({ html: '', js: dynamic }, { files: { html: '', js: '' } }), undefined)
  const many = Array.from({ length: 20 }, (_, i) => '<button id="a' + i + '"> ' + 'x'.repeat(100) + '</button>').join('')
  const hints = revisionActions({ html: many, js: '' }, { files: { html: '', js: '' } })
  assert.equal(hints?.length, 5)
  assert.ok(JSON.stringify(hints).length < 800)
})

test('static differences inform existing reviews without extra turns or forced repairs', async () => {
  const { brief, candidate } = reviewCases[3]!
  const current = { ...candidate.files, html: candidate.files.html + '<button id="extra">UntrustedLabel</button>' }
  for (const instruction of ['修改标题', '重算本月余额']) {
    const stages: string[] = []
    const result = await createProduct({ ...brief, current, instruction }, async (prompt, _, __, stage) => {
      stages.push(stage)
      if (stage === 'compose') return JSON.stringify(candidate)
      const rules = prompt.slice(0, prompt.lastIndexOf('\n'))
      assert.doesNotMatch(rules, /UntrustedLabel/)
      assert.match(rules, /authorized.*renamed.*dynamic.*delegated/)
      assert.equal(JSON.parse(prompt.split('\n').at(-1)!).actionHints[0].id, 'extra')
      return '{"issues":[]}'
    }, new AbortController().signal)
    assert.ok('files' in result)
    assert.deepEqual(stages, instruction === '修改标题' ? ['compose'] : ['compose', 'review'])
  }
})
