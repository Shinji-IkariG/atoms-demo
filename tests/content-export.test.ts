import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test, { type TestContext } from 'node:test'
import { verifiedExamples } from '../server/verified-examples.ts'
import type { Version } from '../shared/contracts.ts'

async function captureExport(t: TestContext) {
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
  const downloads: Blob[] = []
  t.mock.method(URL, 'createObjectURL', (blob:Blob) => { downloads.push(blob); return 'blob:test' })
  t.mock.method(globalThis, 'setTimeout', () => 0)
  Object.defineProperty(globalThis, 'document', { configurable:true, value:{
    createElement: () => ({click() {}}),
  }})
  t.after(() => { Reflect.deleteProperty(globalThis, 'document') })
  return async (title: string, version: Version) => {
    exportPage(title, version)
    const blob = downloads.shift()
    assert.ok(blob)
    return blob.text()
  }
}

test('README 离线清单与内置示例的实际导出一致', async t => {
  const download = await captureExport(t)
  const { title, files } = verifiedExamples.index.result
  const actual = await download(title, {
    id:'example:editorial-calendar:v1', number:1, createdAt:0, notes:'',
    verification:null, scenario:null, previousScenario:null, files,
  })
  const saved = readFileSync(new URL('../examples/editorial-calendar.html', import.meta.url), 'utf8')
  assert.ok(saved === actual, '请按当前内置发稿清单重新导出离线样例，保留固定的示例存储标识')
})

test('离线导出禁用生成，只对具备能力的版本提示，排除项目元数据', async t => {
  const download = await captureExport(t)
  for (const contentAI of [false,true]) {
    const version: Version = {
      id:'test', number:1, contentAI, createdAt:0, notes:'PRIVATE_NOTES',
      verification:null, scenario:null, previousScenario:null,
      files:{html:'<textarea></textarea>',css:'',js:''},
    }
    const html = await download('标题</script>', version)
    assert.equal(html.includes('离线版无法实时生成'), contentAI)
    assert.match(html, /connect-src 'none'/)
    assert.match(html, /values,contentAI:false/)
    assert.doesNotMatch(html, /PRIVATE_NOTES|标题<\/script>|document\.cookie|\/api\//)
  }
})
