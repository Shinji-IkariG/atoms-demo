import { parse } from 'acorn'
import { parseFragment } from 'parse5'
import type { DefaultTreeAdapterMap } from 'parse5'
import type { SourceFiles } from '../shared/contracts.ts'
import { ApiError } from './problem.ts'

function invalid(message: string): never { throw new ApiError(422, 'INVALID_CODE', message) }
const blocked = new Set(['script', 'style', 'meta', 'link', 'base', 'object', 'iframe', 'frame', 'embed', 'portal', 'applet', 'foreignobject'])

// Reject common mistakes early. The actual isolation boundary is the opaque, CSP-constrained iframe.
export function validateFiles(files: SourceFiles) {
  if (!files.html.trim() && !files.js.trim()) invalid('页面缺少内容，请补充 HTML 或 JavaScript。')
  if (/<\/?(?:html|head|body)\b/i.test(files.html)) invalid('HTML 只需要 body 内的内容，请移除整页标签。')
  if (/<\/style\s*>|@import\b|url\(\s*["']?\s*(?:https?:|\/\/)/i.test(files.css)) invalid('样式不能加载外部资源或包含 style 标签。')
  const stack: DefaultTreeAdapterMap['node'][] = [parseFragment(files.html)]
  while (stack.length) {
    const node = stack.pop()!
    if ('childNodes' in node) stack.push(...node.childNodes)
    if ('content' in node) stack.push(node.content)
    if (!('tagName' in node)) continue
    if (blocked.has(node.tagName.toLowerCase())) invalid('请移除 HTML 中的脚本、样式标签或外部嵌入内容。')
    for (const attr of node.attrs) {
      if (/^on/i.test(attr.name) || attr.name === 'srcdoc') invalid('请在 JavaScript 文件中使用 addEventListener 绑定事件。')
      if (['href', 'src', 'srcset', 'xlink:href', 'action', 'formaction', 'poster', 'target', 'ping'].includes(attr.name) &&
          attr.value.trim() && !/^(?:#|data:image\/|data:audio\/|data:video\/)/i.test(attr.value.trim())) {
        invalid('应用使用了外部链接或资源，请改用内嵌内容。')
      }
    }
  }
  try {
    parse(files.js, { ecmaVersion: 'latest', sourceType: 'script' })
  } catch (error) {
    const line = (error as { loc?: { line?: number } }).loc?.line
    invalid('JavaScript' + (line ? ' 第 ' + line + ' 行' : '') + '存在语法错误，请检查代码。')
  }
}
