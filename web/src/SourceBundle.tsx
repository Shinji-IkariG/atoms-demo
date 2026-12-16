import { FileArchive } from 'lucide-react'
import type { Version } from '../../shared/contracts.ts'
import { sourceBundle } from './source-bundle.ts'
import './source-bundle.css'

export function SourceBundle(props: { title: string, version: Version }) {
  const { title, version } = props
  function download() {
    const name = title.replace(/[^\p{L}\p{N} _-]+/gu, '-').trim() || 'Atoms'
    const anchor = document.createElement('a')
    anchor.download = name + '-v' + version.number + '-source.zip'
    const url = URL.createObjectURL(sourceBundle(version.files))
    try {
      anchor.href = url
      anchor.click()
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    }
  }
  return <button className="source-bundle" type="button" onClick={download}
    disabled={!version.files || typeof URL.createObjectURL !== 'function'}>
    <FileArchive size={16} aria-hidden="true" />下载源码 ZIP
  </button>
}
