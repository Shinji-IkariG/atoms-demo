import { readFileSync } from 'node:fs'
import { expect, test } from './session.ts'
import type { Scenario } from '../../shared/checks.ts'

const sandbox = readFileSync('shared/sandbox.html', 'utf8')
type Step = Scenario['steps'][number]
const step = (action: Step['action'], selector: string, value = '') => ({ action, selector, value })
const fill = step('fill', '#amount', '3')
const click = step('click', 'button')
const result = step('contains', 'output', '6')
const selected = step('checked', '#box')
const calculate = 'amount.oninput=()=>out.textContent=amount.value*2;'
const cases: [string, string, Step[], string, (boolean | 'mobile')?, number?][] = [
  ['保留计算结果在后', calculate + 'run.onclick=()=>box.checked=true',
    [fill, result, click, selected, result], 'ok'],
  ['保留计算结果在前', calculate + 'run.onclick=()=>box.checked=true',
    [fill, result, click, result, selected], 'ok'],
  ['首项短暂满足', 'run.onclick=()=>{box.checked=true;out.textContent=6;setTimeout(()=>box.checked=false,220)}',
    [click, selected, result], 'mismatch', false, 2],
  ['整组在点击前已满足', calculate + 'box.checked=true',
    [fill, result, click, selected, result], 'mismatch'],
  ['赋值回显与静态项', 'out.textContent=6', [fill, step('value', 'input', '3'), result], 'mismatch'],
  ['纯展示', '', [], 'ok'],
  ['延迟清空', 'setTimeout(()=>document.body.replaceChildren(),350)', [], 'blank'],
  ['延迟变宽', 'setTimeout(()=>document.body.style.width="1200px",350)', [], 'ok', true],
  ['仅手机溢出', 'setTimeout(()=>document.body.style.width="380px",350)', [], 'ok', 'mobile'],
  ['短暂闪现', 'run.onclick=()=>{out.textContent=6;setTimeout(()=>out.textContent=0,220)}', [click, result], 'mismatch'],
  ['输入已计算但按钮无操作', 'amount.oninput=()=>out.textContent=6', [fill, click, result], 'mismatch'],
  ['禁用结果可读', 'amount.disabled=true;run.onclick=()=>amount.value=6', [click, step('value', '#amount', '6')], 'ok'],
  ['禁用按钮不可点击', 'run.disabled=true', [click, result], 'disabled'],
  ['数字从16变为6', 'out.textContent=16;run.onclick=()=>out.textContent="共6元"', [click, result], 'ok'],
  ['中文时间价格', 'run.onclick=()=>out.textContent="今天12:06，价格6.50元起"',
    [click, step('contains', 'output', '12:06，价格6.50元')], 'ok'],
  ['输入回显', '', [fill, click, step('value', 'input', '3')], 'mismatch'],
  ['选择回显', '', [step('select', 'select', 'b'), step('value', '#choice', 'b')], 'mismatch'],
  ['按钮始终可见', '', [click, step('visible', '#run')], 'mismatch'],
  ['静态结果', 'out.textContent="6"', [fill, click, result], 'mismatch'],
  ['计算结果', 'run.onclick=()=>out.textContent=amount.value*2', [fill, click, result], 'ok'],
  ['清空', 'run.onclick=()=>amount.value=""', [fill, click, step('value', '#amount')], 'ok'],
  ['格式化', 'amount.oninput=()=>amount.value+=".00"', [fill, step('value', '#amount', '3.00')], 'ok'],
  ['勾选', '', [step('click', '#box'), step('checked', '#box')], 'ok'],
  ['显示', 'out.style.display="none";run.onclick=()=>out.style.display="inline-block"', [click, step('visible', 'output')], 'ok'],
  ['逐步变化后回到初值', 'out.textContent="6";run.onclick=()=>out.textContent=13-out.textContent',
    [click, step('contains', 'output', '7'), click, result], 'ok'],
]

for (const number of ['60', '16', '0.6', '6.0', '.6', '-6', '−6', '6,000', '1,600', '6e3']) {
  cases.push(['数字不匹配 ' + number, 'run.onclick=()=>out.textContent="' + number + '"', [click, result], 'mismatch'])
}

for (const [value, text, expected] of [
  ['合计6', '合计60', 'mismatch'],
  ['6元', '16元', 'mismatch'],
  ['6元', '-6元', 'mismatch'],
  ['6元', '16元，优惠6元起', 'ok'],
  ['合计', '本次合计60元', 'ok'],
  ['[6元]', '本次[6元]起', 'ok'],
] as const) {
  cases.push([value + ' 匹配 ' + text, 'run.onclick=()=>out.textContent=' + JSON.stringify(text),
    [click, step('contains', 'output', value)], expected])
}

for (const [name, js, steps, expected, overflow = false, failedStep] of cases) {
  test(name, async ({ page, isMobile }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.route('**/assertions', route => route.fulfill({
      contentType:'text/html', body:'<!doctype html><meta name="viewport" content="width=device-width"><body>',
    }))
    await page.goto('/assertions')
    const html = '<input id="amount"><select id="choice"><option>a</option><option>b</option></select>' +
      '<button id="run">计算</button><input type="checkbox" id="box"><output id="out" style="display:inline-block;min-width:1px;height:20px"></output>'
    const observation = await page.evaluate(({ sandbox, html, js, steps, isMobile }) => new Promise(resolve => {
      const frame = document.createElement('iframe')
      frame.sandbox.add('allow-scripts')
      frame.width = isMobile ? '360' : '1024'
      frame.height = isMobile ? '780' : '720'
      frame.onload = () => {
        const channel = new MessageChannel()
        channel.port1.onmessage = event => resolve(event.data)
        frame.contentWindow!.postMessage({ type:'mount', verify:true, files:{ html, js, css:'' }, steps }, '*', [channel.port2])
      }
      frame.srcdoc = sandbox
      document.body.append(frame)
    }), { sandbox, html, js, steps, isMobile })
    expect(observation).toMatchObject({
      result:expected, step:failedStep ?? (expected === 'disabled' ? 1 : steps.length),
      overflow:overflow === 'mobile' ? isMobile : overflow,
    })
    expect(errors).toEqual([])
  })
}
