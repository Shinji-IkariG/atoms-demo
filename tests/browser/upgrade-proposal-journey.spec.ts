import { serve } from '../../server/http.ts'
import type { ContentBrief } from '../../shared/content.ts'
import type { StartJob, Workspace } from '../../shared/contracts.ts'
import { isolated } from '../support/db.ts'
import { waitForAppSurface } from './app-surface.ts'
import { compose, expect, previewPainted, test } from './session.ts'

const note = '雨后观察到两只白鹭'
const change = '把标题颜色改为绿色'
const choice = '对照原文逐项核对后采用'

for (const branch of ['手工保存', '批准升级', '阻止违规升级', '服务模式重拟提示']) {
  test('本地笔记改色触发应用内 AI 提案 · ' + branch, async ({ page, isMobile }) => {
    const service = branch === '服务模式重拟提示'
    const manual = branch !== '批准升级'
    const db = await isolated()
    const calls: ContentBrief[] = []
    const posts: StartJob[] = []
    const requests: unknown[] = []
    const stop = await serve(db.store, {
      mode:service ? 'service' : 'local',
      async ready() { return true },
      async generateContent(input) {
        calls.push(input)
        return '白鹭观察'
      },
      async generate(input, _signal, started) {
        await started()
        // Always suggest AI on the direct edit. The negative case ignores the veto even on retry.
        const ai = !!input.current && (!input.plan || branch !== '手工保存')
        const result = {
          title:'观察笔记', notes:'保存观察记录',
          blueprint:{
            goal:'记录观察', steps:['输入笔记','保存'], checks:['查看笔记'], storage:'本地', limits:[], questions:[],
            architecture:{
              audience:'观察者', modules:['笔记'], flow:'输入后保存', recovery:'恢复笔记',
              ai:ai ? { purpose:'拟标题', input:'笔记', output:'标题' } : null,
            },
          },
          files:{
            html:'<h1>笔记</h1><input aria-label="记录"><button>保存</button><output></output>' +
              (ai ? '<button id="suggest">拟标题</button><p></p>' : ''),
            css:'h1 {color:' + (input.current ? 'green' : 'blue') + '}',
            js:`const out = document.querySelector('output')
              out.textContent = appStore.get('note','')
              document.querySelector('button').onclick = () => {
                out.textContent = document.querySelector('input').value
                appStore.set('note',out.textContent)
              }` + (ai ? `
              document.querySelector('#suggest').onclick = async () => {
                const result = document.querySelector('p')
                try { result.textContent = await appAI.generate({instruction:'拟标题',input:out.textContent}) }
                catch (error) { result.textContent = error.message }
              }` : ''),
          },
        }
        // Service deployments can return an AI proposal but cannot run AI files.
        if (service && ai) return { title:result.title, notes:result.notes, blueprint:result.blueprint }
        return result
      },
    }, '127.0.0.1', 0, false)
    try {
      const home = 'http://127.0.0.1:' + stop.port
      page.on('request', req => {
        if (req.method() !== 'POST') return
        if (req.url().endsWith('/jobs')) posts.push(req.postDataJSON())
        if (req.url().endsWith('/content')) requests.push(req.postDataJSON())
      })
      const button = (name:string) => page.getByRole('button', { name, exact:true })
      await page.goto(home)
      await compose(page).fill('手工保存观察笔记')
      await button('开始构建').click()
      const app = page.frameLocator('iframe[title="应用预览"]')
      const heading = app.locator('h1')
      await expect(heading).toHaveCSS('color','rgb(0, 0, 255)')
      await previewPainted(page)
      await app.getByLabel('记录').fill(note)
      const save = app.getByRole('button',{ name:'保存' })
      await waitForAppSurface(save)
      await save.click()
      await expect(page.getByText('数据已保存')).toBeVisible()
      const url = home + '/api' + new URL(page.url()).pathname + '/workspace'
      const read = async ():Promise<Workspace> => (await page.request.get(url)).json()
      const original = await read()
      expect(original.active?.number).toBe(1)
      expect(original.active?.contentAI).toBeFalsy()
      expect(original.data.values).toEqual({ note })
      const unchanged = (state:Workspace) => {
        expect(state.active?.id).toBe(original.active!.id)
        expect(state.versions).toHaveLength(1)
        expect(state.data).toEqual(original.data)
        expect(requests).toEqual([])
        expect(calls).toEqual([])
      }
      // Reopen the saved note so the editor has no pending form input to protect.
      await page.reload()
      await expect(app.locator('output')).toHaveText(note)
      if (isMobile) await button('对话').click()
      await page.getByLabel('继续描述需求').fill(change)
      if (service) {
        await button('创作模式，当前为构建').click()
        await page.getByRole('button', { name:/^计划/ }).click()
      }
      await button('发送').click()
      const review = page.getByRole('article').filter({ hasText:change })
      const notice = review.getByRole('status').filter({ hasText:'此方案建议新增应用内 AI' })
      await expect(notice).toBeVisible()
      await expect(notice).toContainText('上一版仍可使用，AI 不会自动开启')
      if (service) {
        await expect(notice).toContainText('可补充「只用本地逻辑」后重新拟定')
        await expect(review.getByRole('button',{ name:'确认构建', exact:true })).toBeDisabled()
        unchanged(await read())
        return
      }
      await expect(notice).toContainText('可勾选「只用本地逻辑」')
      await expect(notice).toContainText('每次调用前也会单独确认')
      await review.getByRole('button',{ name:choice }).click()
      const toggle = review.getByRole('checkbox',{ name:'只用本地逻辑，不启用应用内 AI' })
      await expect(toggle).not.toBeChecked()
      if (manual) await toggle.check()
      const pending = await read()
      unchanged(pending)
      expect(pending.jobs).toHaveLength(2)
      expect(pending.jobs[1]).toMatchObject({ instruction:change, status:'complete', blueprint:{ architecture:{ ai:{ purpose:'拟标题' } } } })
      await review.getByRole('button',{ name:'确认构建', exact:true }).click()
      await expect.poll(async () => (await read()).jobs[2]?.status)
        .toBe(branch === '阻止违规升级' ? 'failed' : 'complete')
      expect(posts[2]).toMatchObject({
        proposalId:pending.jobs[1]!.id, baseId:original.active!.id, plan:expect.stringContaining(choice),
      })
      expect(!!posts[2]?.manualOnly).toBe(manual)
      if (branch === '阻止违规升级') {
        for (const index of [2,3]) {
          await expect.poll(async () => (await read()).jobs[index]).toMatchObject({
            status:'failed', notes:expect.stringContaining('应用内 AI 关闭'),
          })
          unchanged(await read())
          if (index === 2) await button('重新发送').click()
        }
        expect(posts[3]?.retryOf).toBe(posts[2]!.id)
        return
      }
      const updated = await read()
      expect(updated.versions).toHaveLength(2)
      expect(updated.active?.number).toBe(2)
      expect(!!updated.active?.contentAI).toBe(!manual)
      expect(updated.data.values).toEqual({ note })
      await expect(heading).toHaveCSS('color','rgb(0, 128, 0)')
      await expect(app.locator('output')).toHaveText(note)
      await previewPainted(page)
      const suggest = app.getByRole('button',{ name:'拟标题' })
      expect(requests).toEqual([])
      expect(calls).toEqual([])
      if (manual) {
        await expect(suggest).toHaveCount(0)
        return
      }
      const consent = page.getByRole('dialog')
      for (const allow of [true,false]) {
        await waitForAppSurface(suggest)
        await suggest.click()
        await expect(consent.locator('pre')).toHaveText(['拟标题',note])
        expect(requests).toHaveLength(allow ? 0 : 1)
        expect(calls).toHaveLength(allow ? 0 : 1)
        await consent.getByRole('button',{ name:allow ? '确认并发送' : '取消' }).click()
        await expect(app.locator('p')).toContainText(allow ? '白鹭观察' : '已取消')
      }
      expect(requests).toEqual([expect.objectContaining({ confirmed:true, instruction:'拟标题', input:note })])
      expect(calls).toEqual([{ instruction:'拟标题', input:note }])
    } finally {
      await page.close()
      await stop()
      await db.drop(true)
    }
  })
}
