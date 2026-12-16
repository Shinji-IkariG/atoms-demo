import { randomUUID } from 'node:crypto'
import { compose, expect, test } from './session.ts'

for (const limit of [3, 4, 7]) {
  test('旧版输入限长 ' + limit + ' 时只验证能实际填写的样本', async ({ page }) => {
    test.setTimeout(30000)
    const button = (name:string) => page.getByRole('button', { name, exact:true })
    await page.goto('/')
    await compose(page).fill('重开保存')
    const first = page.waitForResponse('**/versions/*/verification')
    await button('开始构建').click()
    await first
    const root = '/api' + new URL(page.url()).pathname
    async function edit(attribute:string) {
      const { active } = await (await page.request.get(root + '/workspace')).json()
      const files = { ...active.files, html:active.files.html.replace(/<input[^>]*>/, '<input ' + attribute + '>') }
      const response = await page.request.post(root + '/edits', { data:{ id:randomUUID(), baseId:active.id, files } })
      expect(response.ok()).toBeTruthy()
      const checked = page.waitForResponse('**/versions/*/verification')
      await page.reload()
      return (await checked).json()
    }
    const report = await edit('maxlength="' + limit + '"')
    const input = page.frameLocator('iframe[title="应用预览"]').locator('input')
    await input.fill('1234567')
    await expect(input).toHaveValue('1234567'.slice(0, limit))
    await edit('')
    await button('版本历史').click()
    await button('与当前版对比').first().click()
    const panel = page.locator('.cross-version')
    await expect(panel).toContainText('v2 → 当前 v3')
    await button('检查旧版数据沿用').click()
    await expect(panel.getByRole('status')).toContainText(limit < 7 ? '暂时无法判断' : '当前版已读取并保留样本')
    const result = limit < 4 ? { result:'mismatch', step:1, wrote:false } : { result:'ok' }
    expect(report).toMatchObject({ desktop:result, mobile:result, reopen:limit < 7 ? 'inconclusive' : 'ok' })
  })
}

for (const [field, value, accepted] of [
  ['<textarea maxlength="3">abc</textarea>', '😀ab', false],
  ['<textarea maxlength="3">abc</textarea>', '😀a', true],
  ['<input maxlength="0">', 'a', false],
  ['<input type="number" maxlength="1">', '123', true],
] as const) {
  test(field + ' 填写 ' + value, async ({ page }) => {
    await page.goto('/')
    const observation = await page.evaluate(({ field, value }) => new Promise(resolve => {
      const frame = document.createElement('iframe')
      frame.sandbox.add('allow-scripts')
      frame.onload = () => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = ({ data }) => {
          if (data.type !== 'observation') return
          port1.close()
          frame.remove()
          resolve(data)
        }
        frame.contentWindow!.postMessage({
          type:'mount', verify:true, values:{},
          files:{
            html:field + '<output></output>', css:'',
            js:'document.oninput=e=>{appStore.set("changed",true);document.querySelector("output").textContent=e.target.value}',
          },
          steps:[
            { action:'fill', selector:'textarea,input', value },
            { action:'contains', selector:'output', value },
          ],
        }, '*', [port2])
      }
      frame.src = '/sandbox'
      document.body.append(frame)
    }), { field, value })
    expect(observation).toMatchObject(accepted
      ? { result:'ok', wrote:true }
      : { result:'mismatch', step:1, wrote:false })
  })
}
