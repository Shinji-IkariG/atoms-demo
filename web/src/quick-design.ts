import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'

const skip = new Set(['script', 'style', 'template', 'textarea', 'title', 'noscript', 'iframe',
  'xmp', 'noembed', 'noframes', 'plaintext', 'option', 'select', 'datalist', 'object'])

export function staticTexts(html: string) {
  const items: { start: number, end: number, label: string, value: string }[] = []
  const stack: DefaultTreeAdapterMap['node'][] = [parseFragment(html, { sourceCodeLocationInfo:true })]
  while (stack.length) {
    const node = stack.pop()!
    if ('tagName' in node && (node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || skip.has(node.tagName))) continue
    if ('childNodes' in node) {
      for (const child of node.childNodes) stack.push(child)
    }
    const loc = node.sourceCodeLocation
    if (!('value' in node) || !loc || !node.value.trim()) continue
    const raw = html.slice(loc.startOffset, loc.endOffset)
    // Malformed tables can make parse5 combine text from disjoint source ranges.
    if (raw.includes('<') || !raw.trim()) continue
    const start = loc.endOffset - raw.trimStart().length
    const end = loc.startOffset + raw.trimEnd().length
    const parent = node.parentNode
    const tag = parent && 'tagName' in parent ? parent.tagName : '文本'
    // Match literal whitespace only. Encoded spaces belong to the editable value.
    const before = raw.slice(0, start - loc.startOffset).replace(/\r\n/g, '\n').length
    const after = raw.slice(end - loc.startOffset).replace(/\r\n/g, '\n').length
    const value = node.value.slice(before, node.value.length - after)
    items.push({ start, end, value, label: tag + ' · 第 ' + loc.startLine + ' 行' })
  }
  return items.sort((a,b) => a.start - b.start)
}

export function replaceText(html: string, item: ReturnType<typeof staticTexts>[number], text: string) {
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return html.slice(0, item.start) + escaped + html.slice(item.end)
}

export const themes = [
  { name:'鸢尾紫', accent:'#6048d8', background:'#f5f3ff', font:'system-ui, sans-serif', radius:12 },
  { name:'松石绿', accent:'#087568', background:'#effaf6', font:'system-ui, sans-serif', radius:22 },
  { name:'陶土红', accent:'#a53e24', background:'#fff6ee', font:'Georgia, serif', radius:4 },
].map(theme => ({
  ...theme,
  css: `\n/* Atoms Quick Design · ${theme.name} */
body { background-color: ${theme.background} !important; color: #24242a; font-family: ${theme.font} !important; accent-color: ${theme.accent}; }
body :is(button, input, select, textarea) { font-family: inherit; border-radius: ${theme.radius}px !important; }
body button:not(:disabled) { background-color: ${theme.accent} !important; color: white !important; }
body :is(h1, h2, a) { color: ${theme.accent} !important; }\n`,
}))

// Only replace an exact, untouched suffix generated here.
export function withTheme(css: string, theme?: typeof themes[number]) {
  const current = themes.find(t => css.endsWith(t.css))
  return (current ? css.slice(0, -current.css.length) : css) + (theme?.css ?? '')
}
