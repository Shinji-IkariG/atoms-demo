import { FileArchive } from 'lucide-react'
import type { Version, SourceFiles } from '../../shared/contracts.ts'
import { sourceBundle } from './source-bundle.ts'
import './source-bundle.css'

export function SourceBundle(props: { title: string, version: Version, draft?: SourceFiles }) {
  const { title, version, draft } = props
  function download() {
    const name = title.replace(/[^\p{L}\p{N} _-]+/gu, '-').trim() || 'Atoms'
    const anchor = document.createElement('a')
    anchor.download = name + '-v' + version.number + (draft ? '-draft' : '') + '-source.zip'
    const url = URL.createObjectURL(sourceBundle(draft ?? version.files))
    try {
      anchor.href = url
      anchor.click()
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    }
  }
  return <button className="source-bundle" type="button" onClick={download}
    title={draft ? '包含已暂存的代码，不包含应用数据' : '下载此版本代码，不包含应用数据'}
    disabled={!version.files || typeof URL.createObjectURL !== 'function'}>
    <FileArchive size={16} aria-hidden="true" />{draft ? '下载草稿 ZIP' : '下载源码 ZIP'}
  </button>
}
