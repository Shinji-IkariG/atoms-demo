import assert from 'node:assert/strict'
import test from 'node:test'
import { crc32 } from 'node:zlib'
import { sourceBundle } from '../web/src/source-bundle.ts'

test('source ZIP preserves UTF-8 fragments and excludes extra fields', async () => {
  const files = { html: '<p>你好🌱</p>\r\n', css: '', js: '/* 测试 */'.repeat(9000), data: 'private-marker' }
  const blob = sourceBundle(files)
  assert.equal(blob.type, 'application/zip')
  const zip = Buffer.from(await blob.arrayBuffer())
  assert.ok(!zip.includes(files.data))
  const end = zip.length - 22
  assert.equal(zip.readUInt32LE(end), 0x06054b50)
  assert.equal(zip.readUInt16LE(end + 10), 4)
  let record = zip.readUInt32LE(end + 16)
  assert.equal(record + zip.readUInt32LE(end + 12), end)
  let offset = 0
  for (const [name, expected] of [
    ['index.html', files.html], ['style.css', files.css], ['main.js', files.js], ['README.txt', null],
  ] as const) {
    assert.equal(zip.readUInt32LE(record), 0x02014b50)
    assert.equal(zip.readUInt32LE(record + 42), offset)
    assert.equal(zip.readUInt32LE(offset), 0x04034b50)
    assert.equal(zip.readUInt16LE(offset + 6), 0x0800)
    assert.equal(zip.readUInt16LE(offset + 8), 0)
    const length = zip.readUInt16LE(offset + 26)
    const start = offset + 30 + length
    assert.equal(zip.toString('utf8', offset + 30, start), name)
    assert.equal(zip.toString('utf8', record + 46, record + 46 + length), name)
    const data = zip.subarray(start, start + zip.readUInt32LE(offset + 18))
    assert.equal(zip.readUInt32LE(offset + 14), crc32(data))
    assert.equal(zip.readUInt32LE(record + 16), crc32(data))
    if (expected === null) assert.match(data.toString(), /预览片段.*appStore.*appAI.*离线 HTML.*无法使用 AI/s)
    else assert.equal(data.toString(), expected)
    offset = start + data.length
    record += 46 + length
  }
  assert.equal(offset, zip.readUInt32LE(end + 16))
  assert.equal(record, end)
})
