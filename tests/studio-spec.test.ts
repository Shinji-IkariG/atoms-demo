import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseStudio, studioConfig, studioConfigSchema, type StudioConfig } from '../bridge/studio/spec.ts'

const article = { id: 'article', label: '长文', hint: '选择主题', instruction: '根据素材撰写正文。' } as const
const config: StudioConfig = {
  title: '云杉创作室', subtitle: '管理稿件与日程', entity: '客户', focus: '介绍新品',
  topics: ['产品故事', '使用技巧'], channels: ['月刊', '短视频'],
  formats: [article], ai: false, calendar: true, insights: false, accent: '#0aF1bC',
}

test('single and multiple formats preserve independent capability choices', () => {
  assert.deepEqual(parseStudio(config), config)
  const formats = ['article', 'graphic', 'script', 'video', 'campaign', 'social']
    .map(id => ({ ...article, id, label: id, instruction: '稿'.repeat(300) }))
  const multi = { ...config, formats, ai: true, calendar: false, insights: true }
  assert.deepEqual(parseStudio(multi), multi)
})

test('strict fields, array bounds and normalized option uniqueness', () => {
  for (const key of Object.keys(config)) {
    assert.throws(() => parseStudio({ ...config, [key]: undefined }))
  }
  for (const patch of [
    { extra: true }, { ai: 1 }, { calendar: 'false' }, { title: '文'.repeat(49) },
    { topics: [] }, { channels: [] }, { formats: [] },
    { topics: Array.from({ length: 13 }, (_, i) => String(i)) },
    { channels: ['APP', ' ａｐｐ '] }, { topics: ['故事', ' 故事'] },
    { formats: [article, { ...article, label: '短文' }] },
    { formats: [article, { ...article, id: 'script' }] },
  ]) assert.equal(studioConfig.safeParse({ ...config, ...patch }).success, false)

  for (const patch of [
    { id: 'other' }, { label: ' ' }, { hint: undefined }, { instruction: '稿'.repeat(301) },
    { instruction: '😀'.repeat(151) }, { extra: true },
  ]) assert.throws(() => parseStudio({ ...config, formats: [{ ...article, ...patch }] }))
})

test('reject unsafe text before trimming and require a six-digit hex color', () => {
  for (const value of [' ', '<br>', '`', '\0稿', '稿\n', '\t稿', '\u0085', '稿\u202e', '稿\ud800', '\u200b']) {
    assert.throws(() => parseStudio({ ...config, focus: value }))
    assert.throws(() => parseStudio({ ...config, formats: [{ ...article, instruction: value }] }))
  }
  for (const accent of ['#fff', 'abcdef', '#12345678', '#12345G', '#123456\n', '#123456;color:red']) {
    assert.throws(() => parseStudio({ ...config, accent }))
  }
})

test('parse errors expose neither unexpected keys nor underlying exceptions', () => {
  for (const raw of [null, { ...config, fictionalSecret: true },
    { get title() { throw new Error('fictionalSecret') } }]) {
    assert.throws(() => parseStudio(raw), { name: 'Error', message: '内容工作区配置无效' })
  }
})

test('structured output only uses supported constraints and requires every field', () => {
  const keys = new Set(['type', 'properties', 'required', 'additionalProperties', 'items',
    'enum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern'])
  function check(schema: typeof studioConfigSchema) {
    for (const key of Object.keys(schema)) assert.ok(keys.has(key), key)
    if (schema.type === 'object') {
      assert.equal(schema.additionalProperties, false)
      assert.deepEqual(schema.required, Object.keys(schema.properties!))
      for (const child of Object.values(schema.properties!)) check(child as typeof schema)
    }
    if (schema.type === 'array') check(schema.items as typeof schema)
  }
  check(studioConfigSchema)
  assert.deepEqual(studioConfigSchema.required, Object.keys(config))
})
