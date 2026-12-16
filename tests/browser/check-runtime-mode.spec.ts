import { openStore } from '../../server/database.ts'
import { serve } from '../../server/http.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

for (const mode of ['service', 'local'] as const) {
  test(mode + ' 检查记录按工作区能力说明应用内 AI 的验证范围', async ({ page, isMobile }) => {
    const db = await isolated()
    let stop = await serve(db.store, {
      ...fixture, mode:'local',
      async generate(_input, _signal, started) {
        await started()
        return {
          title:'笔记', notes:'可手动输入笔记。',
          files:{
            html:'<h1>测试页</h1><textarea></textarea><button>摘要</button><output></output>',
            css:'',
            js:`const note = document.querySelector('textarea')
            note.value = appStore.get('note', '')
            note.oninput = () => appStore.set('note', note.value)
            document.querySelector('button').onclick = async () => {
              document.querySelector('output').textContent = await window.appAI.generate({
                instruction:'整理摘要', input:document.querySelector('textarea').value
              })
            }`,
          },
          blueprint:{
            goal:'整理笔记', steps:['输入笔记'], storage:'本地', checks:['保存笔记'], limits:[], questions:[],
            architecture:{ audience:'读者', modules:['笔记'], flow:'填写并保存', recovery:'保留草稿',
              ai:{ purpose:'整理', input:'笔记', output:'摘要' } },
          },
        }
      },
      async generateContent() { throw Error('检查不应调用模型') },
    }, '127.0.0.1', 0, false)
    try {
      const requests: string[] = []
      page.on('request', request => {
        if (request.url().endsWith('/content')) requests.push(request.url())
      })
      await page.goto('http://127.0.0.1:' + stop.port)
      const button = (name:string) => page.getByRole('button', { name, exact:true })
      await compose(page).fill('整理笔记')
      await button('开始构建').click()
      const app = page.frameLocator('iframe[title="应用预览"]')
      await expect(app.locator('h1')).toHaveText('测试页')
      if (mode === 'service') {
        const note = app.locator('textarea')
        const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/data'))
        await note.fill('切换前的笔记')
        expect((await saved).ok()).toBe(true)
        const project = new URL(page.url())
        await page.goto('about:blank')
        await stop()
        const store = await openStore(db.schema)
        stop = await serve(store, {
          ...fixture, mode:'service',
          async generateContent() { throw Error('检查不应调用模型') },
        }, '127.0.0.1', 0, false)
        project.port = String(stop.port)
        await page.goto(project.href)
        await expect(note).toHaveValue('切换前的笔记')
      }
      if (isMobile) await button('工作区').click()
      await button('检查').click()
      const panel = page.locator('.check-panel')
      await expect(panel).toContainText('浏览器检查于')
      const unavailable = '当前工作区无法调用应用内 AI'
      if (mode === 'service') {
        await expect(panel.getByText(unavailable)).toBeVisible()
        await expect(panel).not.toContainText(/应用内 AI 未实测|手动验证应用内 AI/)
      } else {
        await expect(panel.getByText('应用内 AI 未实测')).toBeVisible()
        await expect(panel).toContainText('手动验证应用内 AI')
        await expect(panel).not.toContainText(unavailable)
      }
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(requests).toEqual([])
    } finally {
      await page.close()
      await stop()
      await db.drop(true)
    }
  })
}
