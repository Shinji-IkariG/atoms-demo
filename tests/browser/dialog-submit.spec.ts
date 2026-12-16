import { expect, test, type Page } from '@playwright/test'

async function mount(page: Page, historical = false) {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto('/')
  await page.route('**/blocked', route => {
    errors.push('unexpected request')
    return route.abort()
  })
  await page.evaluate(historical => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts', 'allow-forms')
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:999999;background:white'
    const {port1, port2} = new MessageChannel()
    port1.onmessage = ({data}) => {
      if (data.type === 'save') frame.dataset.saved = data.values.entry
      if (data.type === 'form-submitted') frame.dataset.submitted = 'yes'
    }
    const files = {
      html: `
        <button id="start">打开</button><output></output>
        <form id="outside" method="dialog"></form>
        <dialog>
          <form id="editor" method="DiALog">
            <input name="method" required>
            <input type="hidden" name="closest">
            <button value="ok">确认</button>
            <button value="cancel" formnovalidate>取消</button>
            <button value="stay">留在此处</button>
            <button formmethod="post">POST</button>
            <button formmethod="">空</button>
            <button formmethod=" dialog ">无效</button>
            <button formaction="https://example.invalid/blocked">外部</button>
            <button form="outside">其他表单</button>
          </form>
          <button form="editor" formmethod="DIALOG" value="override">覆盖</button>
          <input type="submit" form="editor" formmethod="dialog" value="输入">
        </dialog>`,
      css: 'dialog{max-width:80vw}input{max-width:100%}',
      js: `
        const dialog = document.querySelector('dialog')
        const input = document.querySelector('[required]')
        const result = document.querySelector('output')
        document.querySelector('#start').onclick = () => {
          dialog.returnValue = ''
          result.textContent = ''
          input.value = appStore.get('entry', '')
          dialog.showModal()
        }
        dialog.onclose = () => result.textContent = dialog.returnValue || 'escape'
        document.onsubmit = event => {
          dialog.dataset.blocked = String(event.defaultPrevented)
          if (event.submitter?.value === 'stay') event.preventDefault()
          if (!event.defaultPrevented && event.submitter?.value === 'ok') appStore.set('entry', input.value)
        }`,
    }
    frame.onload = () => frame.contentWindow!.postMessage({
      type:'mount', files, historical, values:historical ? {entry:'记录'} : {},
    }, '*', [port2])
    frame.src = '/sandbox'
    document.body.append(frame)
  }, historical)
  const host = page.locator('iframe[src="/sandbox"]')
  const app = host.contentFrame()
  const start = app.locator('#start')
  // Wait for the sandbox surface to accept pointer events.
  await expect.poll(async () => {
    await start.hover()
    return start.evaluate(el => el.matches(':hover'))
  }).toBe(true)
  const open = () => start.click()
  await open()
  return {host, app, open, errors, dialog:app.locator('dialog'), input:app.locator('[required]'), result:app.locator('output')}
}

test('原生验证、取消、Esc 与确认保存', async ({page}) => {
  const {host, app, open, errors, dialog, input, result} = await mount(page)
  await app.getByText('确认').click()
  await expect(dialog).toBeVisible()
  await expect(app.locator('[required]:invalid')).toBeVisible()
  await expect(dialog).not.toHaveAttribute('data-blocked')
  await app.getByText('取消').click()
  await expect(result).toHaveText('cancel')
  await open()
  await input.press('Escape')
  await expect(result).toHaveText('escape')
  await expect(host).not.toHaveAttribute('data-saved')
  await open()
  await input.fill('记录')
  await app.getByText('留在此处').click()
  await expect(dialog).toBeVisible()
  await app.getByText('确认').click()
  await expect(result).toHaveText('ok')
  await expect(host).toHaveAttribute('data-saved', '记录')
  await expect(host).toHaveAttribute('data-submitted', 'yes')
  await open()
  await expect(input).toHaveValue('记录')
  expect(errors).toEqual([])
})

test('历史预览按表单归属与提交按钮方法拦截导航', async ({page}) => {
  const {host, app, open, errors, dialog, result} = await mount(page, true)
  const form = app.locator('#editor')
  for (const label of ['POST', '空', '无效', '外部', '其他表单', '确认']) {
    if (label === '确认') await form.evaluate(el => el.setAttribute('method', 'get'))
    await dialog.evaluate(el => el.removeAttribute('data-blocked'))
    await app.getByText(label, {exact:true}).click()
    await expect(dialog).toHaveAttribute('data-blocked', 'true')
    await expect(dialog).toBeVisible()
  }
  await form.evaluate(el => el.setAttribute('action', 'https://example.invalid/blocked'))
  await dialog.evaluate(el => el.removeAttribute('data-blocked'))
  await app.getByText('覆盖').click()
  await expect(dialog).toHaveAttribute('data-blocked', 'true')
  await form.evaluate(el => el.removeAttribute('action'))
  await app.getByText('覆盖').click()
  await expect(result).toHaveText('override')
  await open()
  await app.locator('[type=submit]').click()
  await expect(result).toHaveText('输入')
  await expect(host).not.toHaveAttribute('data-saved')
  await expect(host).not.toHaveAttribute('data-submitted')
  expect(errors).toEqual([])
})
