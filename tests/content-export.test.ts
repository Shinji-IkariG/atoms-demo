import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import type { Version } from '../shared/contracts.ts'

test('离线导出禁用生成，只对具备能力的版本提示，排除项目元数据', async t => {
  // Provide the same raw HTML import as Vite without starting a development server.
  const frame = new URL('../shared/sandbox.html', import.meta.url)
  const hooks = registerHooks({
    load(url, context, next) {
      if (url !== frame.href + '?raw') return next(url, context)
      return { shortCircuit:true, format:'module', source:'export default ' + JSON.stringify(readFileSync(frame,'utf8')) }
    },
  })
  t.after(() => hooks.deregister())
  const {exportPage} = await import('../web/src/export.ts')
  let downloaded: Blob | undefined
  t.mock.method(URL, 'createObjectURL', (blob:Blob) => { downloaded = blob; return 'blob:test' })
  t.mock.method(globalThis, 'setTimeout', () => 0)
  Object.defineProperty(globalThis, 'document', { configurable:true, value:{
    createElement: () => ({click() {}}),
  }})
  t.after(() => { Reflect.deleteProperty(globalThis, 'document') })
  for (const contentAI of [false,true]) {
    const version: Version = {
      id:'test', number:1, contentAI, createdAt:0, notes:'PRIVATE_NOTES',
      verification:null, scenario:null, previousScenario:null,
      files:{html:'<textarea></textarea>',css:'',js:''},
    }
    exportPage('标题</script>', version)
    assert.ok(downloaded)
    const html = await downloaded.text()
    assert.equal(html.includes('离线版无法实时生成'), contentAI)
    assert.match(html, /connect-src 'none'/)
    assert.match(html, /values,contentAI:false/)
    assert.doesNotMatch(html, /PRIVATE_NOTES|标题<\/script>|document\.cookie|\/api\//)
  }
})
