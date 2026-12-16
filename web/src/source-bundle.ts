import type { SourceFiles } from '../../shared/contracts.ts'

const readme = `这里的源码是预览片段。将 index.html 的内容放入页面主体，加载 style.css，再执行 main.js。
源码包不包含项目数据。如需备份记录，请在项目的「数据」页导出 JSON。
草稿 ZIP 包含尚未保存的代码。
数据存储依赖预览环境的 appStore，AI 功能依赖 appAI。
如需独立运行，请点击「下载应用」获取离线 HTML。离线时无法使用 AI。
`

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

// ZIP32, stored without compression. Only the three source fields cross this boundary.
export function sourceBundle(files: SourceFiles): Blob {
  const encoder = new TextEncoder()
  const entries = [
    ['index.html', files.html],
    ['style.css', files.css],
    ['main.js', files.js],
    ['README.txt', readme],
  ] as const
  const local: BlobPart[] = []
  const directory: BlobPart[] = []
  let offset = 0
  let directorySize = 0
  for (const [filename, source] of entries) {
    const name = encoder.encode(filename)
    const data = encoder.encode(source)
    const header = new DataView(new ArrayBuffer(30))
    header.setUint32(0, 0x04034b50, true)
    header.setUint16(4, 20, true)
    header.setUint16(6, 0x0800, true) // UTF-8
    header.setUint16(12, 0x0021, true) // 1980-01-01
    header.setUint32(14, crc32(data), true)
    header.setUint32(18, data.length, true)
    header.setUint32(22, data.length, true)
    header.setUint16(26, name.length, true)
    local.push(header, name, data)

    const record = new DataView(new ArrayBuffer(46))
    record.setUint32(0, 0x02014b50, true)
    record.setUint16(4, 20, true)
    // Version needed through extra field length are identical in both headers.
    new Uint8Array(record.buffer, 6, 26).set(new Uint8Array(header.buffer, 4))
    record.setUint32(42, offset, true)
    directory.push(record, name)
    directorySize += record.byteLength + name.length
    offset += header.byteLength + name.length + data.length
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, entries.length, true)
  end.setUint16(10, entries.length, true)
  end.setUint32(12, directorySize, true)
  end.setUint32(16, offset, true)
  return new Blob([...local, ...directory, end], { type: 'application/zip' })
}
