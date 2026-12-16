import type { Page } from '@playwright/test'
import { serve } from '../../server/http.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, previewPainted, test } from './session.ts'

const first = '蓝色纸船停在石桥旁'
const second = '黄色风筝飞过树林'
const app = (page:Page) => page.frameLocator('iframe[title="应用预览"], iframe[title="应用"]')

async function authorize(page:Page, text:string) {
  await previewPainted(page)
  const frame = app(page)
  await frame.locator('input').fill(text)
  await frame.locator('button').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('pre')).toHaveText(['摘录', text])
  return dialog.getByText('确认并发送')
}

for (const restore of [true, false]) {
  test('跨页冲突：' + (restore ? '恢复历史版' : '启动生成任务') + '后旧授权不能发送，当前版须重新确认', async ({page,isMobile}) => {
    test.setTimeout(30000)
    const calls:string[] = []
    const startedJob = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const db = await isolated()
    const close = await serve(db.store, {
      ...fixture,
      async generate(input, signal, started) {
        await started()
        if (input.instruction === '第三稿') {
          startedJob.resolve()
          await Promise.race([release.promise, new Promise<void>(resolve =>
            signal.addEventListener('abort', () => resolve(), {once:true}))])
        }
        return {
          title:'摘录', notes:'摘录文本', scenario:null,
          blueprint:{
            goal:'摘录', steps:['输入'], storage:'临时', checks:['显示'], limits:[], questions:[],
            architecture:{ audience:'个人', modules:['摘录'], flow:'输入', recovery:'重填',
              ai:{ purpose:'摘录', input:'文本', output:'摘录' } },
          },
          files:{
            html:'<h1>' + input.instruction + '</h1><input><button>摘录</button><output></output>',
            css:'',
            js:`
              document.querySelector('button').onclick = async () => {
                const input = document.querySelector('input').value
                const output = document.querySelector('output')
                try { output.textContent = await appAI.generate({instruction:'摘录', input}) }
                catch (error) { output.textContent = error.message }
              }
            `,
          },
        }
      },
      async generateContent({input}) {
        calls.push(input)
        return '摘录：' + input
      },
    }, '127.0.0.1', 0, false)
    const click = (name:string) => page.getByRole('button', {name, exact:true}).click()
    async function revise(text:string) {
      if (isMobile) await click('对话')
      await page.getByLabel('继续描述需求').fill(text)
      await click('发送')
    }
    try {
      await page.goto('http://127.0.0.1:' + close.port)
      await compose(page).fill('第一稿')
      await click('开始构建')
      const frame = app(page)
      await expect(frame.locator('h1')).toHaveText('第一稿')
      await revise('第二稿')
      await expect(frame.locator('h1')).toHaveText('第二稿')
      const old = await page.context().newPage()
      await old.goto(page.url() + '/preview')
      await expect(app(old).locator('h1')).toHaveText('第二稿')
      const confirm = await authorize(old, first)
      if (restore) {
        await click('版本历史')
        await page.getByRole('dialog', {name:'查看历史版本'}).getByText('版本 1', {exact:true}).click()
        await click('恢复此版')
        const restoreDialog = page.getByRole('dialog', { name:'恢复版本' })
        await expect(restoreDialog).toBeVisible()
        await previewPainted(page)
        const confirmRestore = restoreDialog.getByRole('button', { name:'确认恢复', exact:true })
        if (isMobile) await confirmRestore.tap()
        else await confirmRestore.click()
        // The read-only preview already says 第一稿. Wait for the live frame to replace it.
        await expect(page.locator('.past-note')).toHaveCount(0)
        await expect(page.getByRole('button', { name:'版本历史' })).toContainText('v1')
        await previewPainted(page)
        await expect(frame.locator('h1')).toHaveText('第一稿')
        await expect.poll(() => frame.locator('body').evaluate(() => Reflect.get(window,'appAI').available)).toBe(true)
        await frame.locator('input').fill(second)
      } else {
        await revise('第三稿')
        await startedJob.promise
      }
      const rejected = old.waitForResponse('**/content')
      await confirm.click()
      const response = await rejected
      expect(response.request().postDataJSON().input).toBe(first)
      expect(response.status()).toBe(409)
      await expect(old.getByRole('alert')).toContainText('失效')
      await old.getByText('返回应用').click()
      await expect(app(old).locator('output')).toContainText('失效')
      release.resolve()
      await expect(frame.locator('h1')).toHaveText(restore ? '第一稿' : '第三稿')
      await expect(frame.locator('output')).toBeEmpty()
      const fresh = await authorize(page, second)
      expect(calls).toEqual([])
      const accepted = page.waitForResponse('**/content')
      await fresh.click()
      expect((await accepted).url()).not.toBe(response.url())
      await expect(frame.locator('output')).toHaveText('摘录：' + second)
      await expect(app(old).locator('output')).toContainText('失效')
      expect(calls).toEqual([second])
    } finally {
      release.resolve()
      await close()
      await db.drop(true)
    }
  })
}
