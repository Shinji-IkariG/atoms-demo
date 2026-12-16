import assert from 'node:assert/strict'
import test from 'node:test'
import { Script } from 'node:vm'
import { verifiedExamples } from '../server/verified-examples.ts'

// Compile the embedded scripts for syntax only. Preview code runs in the browser sandbox.
for (const [name, list] of [['cups', 'records'], ['index', 'items'], ['drafts', 'drafts']] as const) {
  test(`${name} returns on storage rejection before replacing the list`, () => {
    const { files: { js, html }, blueprint } = verifiedExamples[name].result
    new Script(js)
    assert.equal(js.match(/window\.appStore\.set\(/g)?.length, 1)
    const guard = /\|\|window\.appStore\.set\([^)]+\)===false\)\{([^{}]+)\}/.exec(js)
    assert.ok(guard)
    assert.match(guard[1]!, /不足.*return(?: false)?$/)
    assert.ok(js.indexOf(list + '=next') >= guard.index + guard[0].length)
    if (name === 'cups') assert.ok(js.indexOf("draft.value=source.value=''") > guard.index)
    for (const text of [html, blueprint.storage]) {
      assert.match(text, /当前工作区.*项目.*独立 HTML.*浏览器.*版本/)
    }
    assert.doesNotMatch(js + html + JSON.stringify(blueprint), /本地保存|本地工作区|本地存储|localStorage/)
  })
}

test('manual Q&A keeps materials in memory', () => {
  assert.doesNotMatch(verifiedExamples.explain.result.files.js, /appStore|localStorage/)
})
