import { useEffect, useRef, useState } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { bracketMatching, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { javascript } from '@codemirror/lang-javascript'
import { Check, Copy, RotateCcw, Save } from 'lucide-react'
import { SourceBundle } from './SourceBundle.tsx'
import type { SourceFiles, Version } from '../../shared/contracts.ts'
import QuickDesign, { type TextDraft } from './QuickDesign.tsx'

const files = [
  { key: 'html', label: 'index.html', name: 'HTML', language: html },
  { key: 'css', label: 'style.css', name: 'CSS', language: css },
  { key: 'js', label: 'main.js', name: 'JS', language: javascript },
] as const
type Props = {
  initialFile?: 'html'|'css', design:boolean, setDesign:(open:boolean) => void,
  textDraft:TextDraft | null, updateText:(draft:TextDraft | null) => void,
  title:string, version:Version, source: SourceFiles, dirty: boolean, readonly: boolean, disabled: boolean,
  onChange: (files: SourceFiles) => void, onReset: () => void, onSave: () => void,
}
export default function Code(props: Props) {
  const [file, setFile] = useState<keyof SourceFiles>(props.initialFile ?? 'html')
  const [copied, setCopied] = useState('')
  const { design, setDesign, textDraft } = props
  const designing = design && !props.readonly
  const resetDialog = useRef<HTMLDialogElement>(null)
  const activeTab = useRef<HTMLButtonElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef(props)
  latest.current = props
  useEffect(() => {
    if (designing) return
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: props.source[file],
        extensions: [
          EditorState.readOnly.of(props.readonly), EditorView.editable.of(!props.readonly),
          EditorView.contentAttributes.of({ 'aria-label': '源代码', spellcheck: 'false' }),
          lineNumbers(), history(), drawSelection(), bracketMatching(), highlightActiveLine(),
          highlightSelectionMatches(), EditorView.lineWrapping, syntaxHighlighting(defaultHighlightStyle),
          keymap.of([{ key: 'Mod-s', run: () => {
            if (!latest.current.disabled && !latest.current.textDraft && latest.current.dirty) latest.current.onSave()
            return true
          } }, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
          files.find(f => f.key === file)!.language(),
          EditorView.updateListener.of(e => {
            if (e.docChanged && e.state.doc.toString() !== latest.current.source[file]) {
              latest.current.onChange({ ...latest.current.source, [file]: e.state.doc.toString() })
            }
          }),
        ],
      }),
    })
    view.current = editor
    return () => { editor.destroy(); view.current = null }
  }, [file, props.readonly, designing])
  useEffect(() => {
    const editor = view.current
    if (editor && editor.state.doc.toString() !== props.source[file]) {
      editor.dispatch({ changes: { from:0, to:editor.state.doc.length, insert:props.source[file] } })
    }
  }, [props.source, file])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(''), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  async function copy() {
    try { await navigator.clipboard.writeText(props.source[file]); setCopied('已复制') }
    catch { setCopied('请手动复制') }
  }
  return <div className="code-area">
    <div className="code-tabs">
      {files.map(({ key, label, name }) => <button aria-label={label} key={key} ref={!designing && file === key ? activeTab : null} aria-pressed={!designing && file === key}
        onClick={() => { setDesign(false); setFile(key) }}><span>{label}</span><b>{name}</b></button>)}
      {!props.readonly && <button className="qd-open" ref={designing ? activeTab : null} aria-pressed={designing}
        onClick={() => setDesign(!designing)}>可视修改</button>}
      {!designing && <button className="icon" onClick={copy} title="复制当前文件">{copied ? <Check size={16}/> : <Copy size={16}/>}</button>}
    </div>
    {designing ? <QuickDesign {...props}/> : <div ref={host} className="code-body"/>}
    <div className="code-foot">
      <span>{copied || (props.readonly ? '只读' : props.dirty ? '代码尚未保存' : '编辑后保存为新版本')}</span>
      <SourceBundle title={props.title} version={props.version} draft={props.dirty ? props.source : undefined}/>
      {props.dirty && <button className="tool" aria-haspopup="dialog" disabled={props.readonly || props.disabled}
        onClick={event => {
          event.currentTarget.focus()
          resetDialog.current?.showModal()
        }} title="还原所有文件"><RotateCcw size={15}/>还原</button>}
      {!props.readonly && <button className="primary" onClick={props.onSave} disabled={props.disabled || !!textDraft || !props.dirty}>
        <Save size={15}/>保存版本</button>}
    </div>
    {props.dirty && !props.readonly && <dialog ref={resetDialog} className="help code-reset"
      aria-labelledby="code-reset-title" aria-describedby="code-reset-description">
      <h3 id="code-reset-title">还原所有文件？</h3>
      <p id="code-reset-description">所有文件将恢复到当前版本。未保存的代码和已暂存的可视修改都会丢失。</p>
      <div>
        <button className="tool" onClick={() => resetDialog.current?.close()}>取消</button>
        <button className="primary" disabled={props.disabled} onClick={() => {
          resetDialog.current?.close()
          props.onReset()
          activeTab.current?.focus()
        }}>确认还原</button>
      </div>
    </dialog>}
  </div>
}
