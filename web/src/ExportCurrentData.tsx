import { useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { api } from './client.ts'
import { exportData } from './export.ts'

export function ExportCurrentData({ id, label }: { id:string, label:string }) {
  const button = useRef<HTMLButtonElement>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'failed'>('idle')

  async function download() {
    const target = button.current
    if (!target || status === 'loading') return
    setStatus('loading')
    try {
      const { project, data } = await api.workspace(id)
      if (button.current !== target) return
      if (project.id !== id) throw new Error('项目不匹配')
      exportData(project.title, data.values)
      setStatus('idle')
    } catch {
      if (button.current === target) setStatus('failed')
    }
  }

  return <div>
    <button ref={button} className="tool" disabled={status === 'loading'} onClick={download}>
      <Download size={15}/>{status === 'loading' ? '正在导出…' : label}
    </button>
    {label === "导出当前数据" && <p>备份只包含导出时已保存的数据。其他页面随后保存的更改会保留在应用中，但不会写入已下载的文件。</p>}
    {status === 'failed' && <small role="alert">最新数据导出失败，请重新点击导出。</small>}
  </div>
}
