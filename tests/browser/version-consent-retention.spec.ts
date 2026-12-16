import type { Page } from '@playwright/test'
import { serve } from '../../server/http.ts'
import type { ContentBrief } from '../../shared/content.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, previewPainted, test } from './session.ts'

const manual = '关闭 AI，只保留手写记录'
const app = (page:Page) => page.frameLocator('iframe[title="应用预览"], iframe[title="应用"]')
const note = '周六观察到两株新芽'

test('关闭 AI、恢复旧版再追改保留手写记录，编辑器和独立预览逐次确认', async ({ page }) => {
  test.setTimeout(40000)
  page.setDefaultTimeout(5000)
  const calls:ContentBrief[] = []
  const requests:string[] = []
  page.context().on('request', request => {
    if (request.url().endsWith('/content')) requests.push(request.url())
  })
  const bases:string[] = []
  const db = await isolated()
  const close = await serve(db.store, {
    ...fixture,
    async generate(input, _signal, started) {
      await started()
      bases.push(input.current?.html ?? '')
      const enabled = input.instruction !== manual
      const title = !input.current ? '观察笔记' : enabled ? '观察日志' : '手写笔记'
      return {
        title, notes:'保存观察记录', scenario:null,
        blueprint:{
          goal:'整理观察记录', steps:['填写记录'], storage:'保存记录', checks:['可重开'], limits:[], questions:[],
          architecture:{ audience:'个人', modules:['笔记'], flow:'输入并保存', recovery:'保留手稿',
            ai:enabled ? { purpose:'提炼摘要', input:'当前记录', output:'摘要' } : null },
        },
        files:{
          html:'<h1>' + title + '</h1><form><input><button id="save">保存</button></form><output></output>' +
            (enabled ? '<button id="ask">摘要</button><p></p>' : ''),
          css:'output,p {display:block}',
          js:`
            const record = document.querySelector('output')
            record.textContent = appStore.get('note', '')
            document.querySelector('form').onsubmit = event => {
              event.preventDefault()
              record.textContent = document.querySelector('input').value
              appStore.set('note', record.textContent)
            }
          ` + (enabled ? `
            document.querySelector('#ask').onclick = async () => {
              const result = document.querySelector('p')
              try { result.textContent = await appAI.generate({instruction:'提炼摘要', input:record.textContent}) }
              catch (error) { result.textContent = error.message }
            }
          ` : ''),
        },
      }
    },
    async generateContent(brief) {
      calls.push(brief)
      return '摘要' + calls.length
    },
  }, '127.0.0.1', 0, false)
  const click = (name:string) => page.getByRole('button', { name, exact:true }).click()
  async function revise(text:string) {
    if (await page.locator('.mobile-modes').isVisible()) await click('对话')
    await page.getByLabel('继续描述需求').fill(text)
    await click('发送')
  }
  async function check(target:Page, title:string, enabled:boolean) {
    const frame = app(target)
    await expect(frame.locator('h1')).toHaveText(title)
    await expect(frame.locator('output')).toHaveText(note)
    await previewPainted(target)
    await expect.poll(() => frame.locator('body').evaluate(() => Reflect.get(window,'appAI').available)).toBe(enabled)
  }
  async function request(target:Page, count:number, cancel = false) {
    const frame = app(target)
    // A previous confirmation can resolve before Chrome routes clicks back to the app.
    await expect(target.getByRole('dialog')).toHaveCount(0)
    await previewPainted(target)
    await frame.locator('#ask').click()
    const dialog = target.getByRole('dialog')
    await expect(dialog.locator('pre')).toHaveText(['提炼摘要', note])
    await expect(dialog.getByText('确认并发送')).toBeEnabled()
    expect(requests).toHaveLength(count)
    expect(calls).toHaveLength(count)
    await dialog.getByText(cancel ? '取消' : '确认并发送', { exact:true }).click()
    await expect(frame.locator('p')).toHaveText(cancel ? '已取消生成。' : '摘要' + (count + 1))
    expect(calls).toHaveLength(cancel ? count : count + 1)
    expect(requests).toHaveLength(calls.length)
  }
  async function standalone() {
    const popup = page.waitForEvent('popup')
    await page.getByRole('link', { name:'在新标签页打开当前应用' }).click()
    return popup
  }
  try {
    await page.goto('http://127.0.0.1:' + close.port)
    await compose(page).fill('观察笔记，支持 AI 摘要')
    await click('开始构建')
    const frame = app(page)
    await frame.locator('input').fill(note)
    await frame.locator('#save').click()
    await expect(page.getByText('数据已保存')).toBeVisible()
    await check(page, '观察笔记', true)
    await request(page, 0)

    await revise(manual)
    await check(page, '手写笔记', false)
    const offline = await standalone()
    await check(offline, '手写笔记', false)
    await offline.close()
    await click('版本历史')
    const history = page.getByRole('dialog', { name:'查看历史版本' })
    await expect(history).toBeVisible()
    // After closing the other tab, wait for Chrome to composite the modal above the preview.
    await previewPainted(page)
    await history.getByText('版本 1', { exact:true }).click()
    await expect(history).toBeHidden()
    await check(page, '观察笔记', false)
    await click('恢复此版')
    const restore = page.getByRole('dialog').filter({ has:page.getByRole('button', { name:'确认恢复', exact:true }) })
    await expect(restore).toBeVisible()
    await expect(restore).toContainText('恢复后将重新启用此版的应用内 AI')
    await expect(restore).toContainText('每次生成仍需单独确认')
    expect(calls).toHaveLength(1)
    await previewPainted(page)
    await click('确认恢复')
    await expect(restore).toBeHidden()
    await expect(page.locator('.past-note')).toHaveCount(0)
    await check(page, '观察笔记', true)
    await request(page, 1, true)
    await request(page, 1)

    await revise('标题改为观察日志，保留 AI 摘要')
    await check(page, '观察日志', true)
    expect(bases).toHaveLength(3)
    expect(bases[1]).toContain('观察笔记')
    expect(bases[2]).toBe(bases[1])
    await request(page, 2)
    const preview = await standalone()
    await check(preview, '观察日志', true)
    await request(preview, 3, true)
    await request(preview, 3)
    expect(requests[1]).toBe(requests[0])
    expect(requests[2]).not.toBe(requests[0])
    expect(requests[3]).toBe(requests[2])
    expect(calls).toEqual(Array(4).fill({ instruction:'提炼摘要', input:note }))
  } finally {
    await close()
    await db.drop(true)
  }
})
