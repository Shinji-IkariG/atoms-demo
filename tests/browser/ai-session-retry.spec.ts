import type { Page } from '@playwright/test'
import { verifiedExamples } from '../../server/verified-examples.ts'
import { CONTENT_TIMEOUT } from '../../shared/limits.ts'
import { compose, expect, previewPainted, test } from './session.ts'

const source = '指示灯亮起。\n按一下蓝色按钮。'
const question = '要按哪个按钮？'
const draft = '手写草稿，待核对'
const files = verifiedExamples.explain.result.files
const answer = (text:string) => JSON.stringify({answer:text, quote:'按一下蓝色按钮。'})

async function open(page:Page, first:'truncated'|'slow', version?:{isMobile:boolean}) {
  await page.clock.install()
  await page.route('**/api/projects/*/workspace', async route => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.active) {
      json.contentEnabled = true
      Object.assign(json.active, {contentAI:true, files})
    }
    await route.fulfill({response, json})
  })
  await page.route('**/api/projects/*/versions/*', async route => {
    const response = await route.fetch()
    await route.fulfill({response, json:{...await response.json(), contentAI:true, files}})
  })
  const calls:{id:string,input:string,confirmed:boolean}[] = []
  const late = Promise.withResolvers<void>()
  const delivered = Promise.withResolvers<void>()
  await page.route('**/content', async route => {
    const body = route.request().postDataJSON()
    calls.push(body)
    const id = body.id
    if (calls.length === 1) {
      if (first === 'truncated') return route.fulfill({contentType:'application/json', body:'{"id":'})
      await late.promise
      await route.fulfill({json:{id,text:answer('过期回答')}})
      delivered.resolve()
      return
    }
    await route.fulfill({json:{id,text:answer('蓝色按钮')}})
  })
  await page.goto('/')
  await compose(page).fill('保存测试')
  await page.getByRole('button',{name:'开始构建'}).click()
  const frame = page.frameLocator('iframe[title="应用预览"]')
  const ask = frame.locator('#ask')
  const access = () => ask.evaluate(() => Reflect.get(window,'appAI').available)
  await expect.poll(access).toBe(true)
  if (version) {
    if (version.isMobile) await page.getByRole('button',{name:'对话',exact:true}).click()
    await page.getByLabel('继续描述需求').fill('更新标题')
    await page.getByRole('button',{name:'发送',exact:true}).click()
    await expect(page.getByTitle('版本历史')).toContainText('v2')
    await expect.poll(access).toBe(true)
  }
  await previewPainted(page)
  const original = frame.locator('#source')
  const query = frame.locator('#question')
  const editor = frame.locator('#draft')
  async function write() {
    await original.fill(source)
    await query.fill(question)
    await frame.locator('#manual').click()
    await editor.fill(draft)
  }
  async function check(expected = draft) {
    await expect(original).toHaveValue(source)
    await expect(query).toHaveValue(question)
    await expect(editor).toHaveValue(expected)
    await expect(editor).toBeEditable()
  }
  const dialog = page.getByRole('dialog')
  async function send(previous:number) {
    await ask.click()
    const confirm = dialog.getByText('确认并发送')
    await expect(confirm).toBeEnabled()
    expect(calls).toHaveLength(previous)
    await confirm.click()
    await expect.poll(() => calls.length).toBe(previous + 1)
    expect(calls[previous]).toMatchObject({id:expect.any(String),confirmed:true,input:'【说明书原文】\n'+source+'\n【问题】\n'+question})
  }
  async function release() {
    late.resolve()
    await delivered.promise
    await previewPainted(page)
  }
  await write()
  await send(0)
  return {dialog, calls, send, check, write, release, access}
}

for (const mode of ['协议截断','停止生成','超时'] as const) {
  test(mode+'后保留原文和手写草稿，仅确认重试一次，迟到回答无效', async ({page}) => {
    const {dialog,calls,send,check,release} = await open(page, mode === '协议截断' ? 'truncated' : 'slow')
    if (mode === '停止生成') {
      await dialog.getByText('停止生成').click()
    } else {
      if (mode === '超时') await page.clock.fastForward(CONTENT_TIMEOUT + 1)
      await expect(dialog.getByRole('alert')).toContainText(mode === '超时' ? '生成超时' : '暂时无法生成')
      await dialog.getByText('返回应用').click()
    }
    await check()
    await page.clock.fastForward(CONTENT_TIMEOUT + 1)
    await send(1)
    await check('蓝色按钮')
    if (mode !== '协议截断') await release()
    await check('蓝色按钮')
    expect(calls).toHaveLength(2)
    expect(new Set(calls.map(call => call.id)).size).toBe(2)
  })
}

test('停止后切换历史版本，迟到回答不覆盖历史预览中的新草稿', async ({page,isMobile}) => {
  const {dialog,calls,write,check,release,access} = await open(page,'slow',{isMobile})
  await dialog.getByText('停止生成').click()
  await check()
  async function selectPrevious(discard:boolean) {
    await page.getByTitle('版本历史').click()
    const previous = dialog.getByText('版本 1',{exact:true})
    await Promise.all([
      page.waitForEvent('dialog').then(async prompt => {
        expect(prompt.type()).toBe('confirm')
        expect(prompt.message()).toBe('预览中有未保存的输入。确定放弃输入并切换版本吗？取消将保留当前输入。')
        if (discard) await prompt.accept()
        else await prompt.dismiss()
      }),
      isMobile ? previous.tap() : previous.click(),
    ])
  }
  await selectPrevious(false)
  await expect(page.getByText('恢复此版',{exact:true})).toBeHidden()
  await check()
  await expect.poll(access).toBe(true)
  expect(calls).toHaveLength(1)
  await selectPrevious(true)
  await expect(page.getByText('恢复此版')).toBeVisible()
  await expect.poll(access).toBe(false)
  await previewPainted(page)
  await write()
  await release()
  await check()
  expect(calls).toHaveLength(1)
})
