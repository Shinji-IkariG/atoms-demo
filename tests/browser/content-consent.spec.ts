import type { Page } from '@playwright/test'
import { compose, expect, test } from './session.ts'

const instruction = '  改写 <b>原文</b>  '
const input = '\n' + 'W'.repeat(3997) + '\t末'
async function open(page:Page, workspace = true, version = true) {
  let path = ''
  let revision = 0
  await page.route('**/api/projects/*/workspace', async route => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.active) {
      json.contentEnabled = workspace
      json.active.contentAI = version
      path = '/api/projects/' + json.project.id + '/versions/' + json.active.id + '/content'
      revision = json.project.revision
    }
    await route.fulfill({ response, json })
  })
  await page.route('**/sandbox', route => route.fulfill({ contentType:'text/html; charset=utf-8', body:`
    <button>申请</button><span></span><output></output>
    <script>
    onmessage = e => {
      const port = e.ports[0], state = document.querySelector('span')
      state.textContent = String(e.data.contentAI)
      let n = 0
      document.querySelector('button').onclick = event => {
        const message = {type:'content-request',token:String(++n),
          instruction:${JSON.stringify(instruction)},input:${JSON.stringify(input)},
          revision:0,projectId:'fake',path:'/wrong',confirmed:true}
        if (event.isTrusted) event.currentTarget.dataset.click = message.token
        port.postMessage(message)
        port.postMessage(message)
      }
      port.onmessage = ({data}) => {
        if (data.type === 'content-access') state.textContent = String(data.enabled)
        if (data.type === 'content-result') document.querySelector('output').textContent +=
          data.token + '=' + (data.text || data.error) + '|'
      }
      port.postMessage({type:'ready'})
    }
    </script>` }))
  await page.goto('/')
  await compose(page).fill('保存测试')
  await page.getByRole('button', { name:'开始构建' }).click()
  const frame = page.frameLocator('iframe[title="应用预览"]')
  const access = frame.locator('span')
  await expect(access).toHaveText(String(workspace && version))
  const dialog = page.getByRole('dialog')
  const request = frame.locator('button')
  async function clickRequest(token = 1) {
    await expect(dialog).toHaveCount(0)
    await expect(request).toBeVisible()
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    await request.click()
    await expect(request).toHaveAttribute('data-click', String(token))
  }
  return { path, revision, access, clickRequest, output:frame.locator('output'), dialog,
    confirm:dialog.getByText('确认并发送') }
}

test('逐次确认完整文本、取消、私有端口单次回传', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:560 })
  const { path, revision, clickRequest, output, dialog, confirm } = await open(page)
  const calls:unknown[] = []
  await page.route('**/content', route => {
    const body = route.request().postDataJSON()
    calls.push({ path:new URL(route.request().url()).pathname, body })
    return route.fulfill({ json:{ id:body.id, text:'完成' } })
  })
  await clickRequest()
  await expect(dialog.getByText('取消')).toBeFocused()
  expect(await dialog.locator('pre').allTextContents()).toEqual([instruction,input])
  await expect(confirm).toBeInViewport({ ratio:1 })
  await expect(confirm).toBeEnabled()
  await confirm.evaluate(button => (button as HTMLButtonElement).click())
  await page.keyboard.press('Escape')
  await expect(output).toHaveText('1=已取消生成。|')
  expect(calls).toHaveLength(0)
  await clickRequest(2)
  await confirm.click()
  await expect(output).toHaveText('1=已取消生成。|2=完成|')
  expect(calls).toEqual([{ path, body:{ id:expect.stringMatching(/^[a-f0-9-]{36}$/), revision, instruction, input, confirmed:true } }])
})

test('切换工作区撤权，独立预览停止及拒绝错误响应', async ({ page, isMobile }) => {
  const { access, clickRequest, output, dialog, confirm } = await open(page)
  await page.getByTitle('点选元素').click()
  await expect(access).toHaveText('false')
  await page.getByTitle('点选元素').click()
  await expect(access).toHaveText('true')
  await page.getByRole('button', { name:'代码', exact:true }).click()
  await expect(access).toHaveText('false')
  await page.getByRole('button', { name:'预览', exact:true }).click()
  await expect(access).toHaveText('true')
  if (isMobile) {
    await page.getByRole('button', { name:'对话', exact:true }).click()
    await expect(access).toHaveText('false')
  }
  await page.goto(page.url() + '/preview')
  await expect(access).toHaveText('true')
  let calls = 0
  const gate = Promise.withResolvers<void>()
  await page.route('**/content', async route => {
    const id = ++calls === 1 ? route.request().postDataJSON().id : 'wrong'
    await gate.promise
    await route.fulfill({ json:{ id, text:'不可投递' } })
  })
  await clickRequest()
  await confirm.click()
  await expect.poll(() => calls).toBe(1)
  await dialog.getByText('停止生成').click()
  gate.resolve()
  await expect(output).toHaveText('1=已取消生成。|')
  await expect(access).toHaveText('true')
  await clickRequest(2)
  await expect(dialog.getByText('取消')).toBeFocused()
  await confirm.click()
  await expect(dialog.getByRole('alert')).toContainText('暂时无法生成')
  expect(calls).toBe(2)
  await dialog.getByText('返回应用').click()
  await expect(output).toHaveText('1=已取消生成。|2=暂时无法生成内容，请稍后再试。|')
})

for (const workspace of [true,false]) {
  test((workspace ? '版本' : '工作区') + '未启用时拒绝申请', async ({ page }) => {
    const { clickRequest, output, dialog } = await open(page, workspace, !workspace)
    await clickRequest()
    await expect(output).toContainText('请在当前预览中主动操作')
    await expect(dialog).toHaveCount(0)
  })
}

test('等待期间切换代码撤权，迟到结果不能送回', async ({ page }) => {
  const { access, clickRequest, output, dialog, confirm } = await open(page)
  const gate = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  await page.route('**/content', async route => {
    started.resolve()
    await gate.promise
    await route.fulfill({ json:{ id:route.request().postDataJSON().id, text:'迟到结果' } })
  })
  await clickRequest()
  await confirm.click()
  await started.promise
  // Simulate an editor state change while the native modal blocks pointer input.
  await page.locator('.stage-tabs button').filter({ hasText:'代码' }).dispatchEvent('click')
  await expect(access).toHaveText('false')
  gate.resolve()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name:'预览', exact:true }).click()
  await expect(access).toHaveText('true')
  await expect(output).toHaveText('1=已取消生成。|')
})
