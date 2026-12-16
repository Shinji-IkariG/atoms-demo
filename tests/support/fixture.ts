import { setTimeout } from 'node:timers/promises'
import type { Generator } from '../../server/provider.ts'

export const fixture: Generator = {
  mode: 'local',
  async ready() { return true },
  async generate(input, signal, started) {
    await started()
    await setTimeout(input.instruction === '停止测试' ? 25000 : input.instruction === '等待补充' ? 3000 : 330, undefined, { signal })
    const title = '交互测试'
    if (input.kind === 'plan') return { title, notes: '1. 输入文字并保存。\n2. 重新打开后回显。' }
    if (input.instruction === '错误测试') throw Error('test failure')
    return {
      title, notes: '输入文字后点击保存。',
      scenario:input.instruction === '静态测试' ? null : {
        name:'输入并保存文字',
        steps:[
          { action:'fill', selector:'input', value:'试写副本' },
          { action:'click', selector:'form button', value:'' },
          { action:'contains', selector:'output', value:input.instruction === '断言失败' ? '不匹配' : '试写副本' },
        ],
      },
      files: {
        html: '<main><h1>' + (input.current ? '新版' : '测试页') + '</h1><form><input aria-label="待保存"><button>保存</button></form><output></output></main>',
        css: 'main {padding:20px;font-family:sans-serif} h1 {font-size:24px;color:' + (input.current ? 'green':'blue') + '}',
        js: 'const output=document.querySelector("output");output.textContent=appStore.get("answer","");document.querySelector("form").onsubmit=e=>{e.preventDefault();output.textContent=document.querySelector("input").value;appStore.set("answer",output.textContent)}',
      },
    }
  },
}
