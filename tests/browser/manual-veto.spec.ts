import { serve } from '../../server/http.ts'
import type { StartJob, Workspace } from '../../shared/contracts.ts'
import { planText } from '../../shared/intent-view.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

const proposal = {
  goal:'用 AI 整理摘录的标题和摘要', steps:['录入摘录','整理标题和摘要'],
  checks:['显示整理结果'], storage:'本地保存', limits:[],
  questions:[{ question:'排序方式', choices:['按日期','按标题'] }],
  architecture:{
    audience:'读者', modules:['标题','摘要'], flow:'输入摘录后确认整理', recovery:'保留原文',
    ai:{ purpose:'整理摘录', input:'当前摘录', output:'标题和摘要' },
  },
}

for (const { note, veto } of [
  { note:'关闭应用内 AI，全部改为手动填写。', veto:true },
  { note:'“关闭应用内 AI，全部改为手动填写。”', veto:false },
  { note:'只关闭标题 AI，保留摘要 AI', veto:false },
  { note:'关闭应用内 AI，OCR 继续允许', veto:false },
]) {
  test('批准前反馈的应用内 AI 边界 · ' + note, async ({ page }) => {
    const db = await isolated()
    const generations:string[] = []
    let contentCalls = 0
    let contentRequests = 0
    // Keep the same AI-capable artifact across cases so only server enforcement can reject it.
    const stop = await serve(db.store, {
      ...fixture,
      mode:'local',
      async generateContent() {
        contentCalls++
        return '摘要'
      },
      async generate(input, _signal, started) {
        generations.push(input.kind)
        await started()
        const result = { title:'摘录', notes:'整理摘录', blueprint:proposal }
        if (input.kind === 'plan') return result
        return {
          ...result, blueprint:{ ...proposal, questions:[] },
          files:{ html:'<main>摘录</main>', css:'', js:'function summarize(input){return window.appAI.generate({instruction:"整理摘要",input})}' },
        }
      },
    }, '127.0.0.1', 0, false)
    try {
      const home = 'http://127.0.0.1:' + stop.port
      const posts:StartJob[] = []
      page.on('request', request => {
        if (new URL(request.url()).pathname.endsWith('/content')) contentRequests++
        if (request.method() === 'POST' && request.url().endsWith('/jobs')) posts.push(request.postDataJSON())
      })
      await page.goto(home)
      await compose(page).fill(proposal.goal)
      await page.getByRole('button', { name:'先看方案', exact:true }).click()
      const dialog = page.getByRole('dialog', { name:'确认初步方案' })
      await dialog.getByRole('button', { name:'按日期', exact:true }).click()
      await dialog.getByLabel('方案反馈').fill(note)
      const url = home + '/api' + new URL(page.url()).pathname + '/workspace'
      await dialog.getByRole('button', { name:'批准并构建' }).click()

      const workspace = async ():Promise<Workspace> => {
        const response = await page.request.get(url)
        expect(response.ok()).toBe(true)
        return response.json()
      }
      await expect.poll(async () => (await workspace()).jobs[1]?.status).toBe(veto ? 'failed' : 'complete')
      const { jobs, versions, active } = await workspace()
      const plan = planText(proposal) + '\n排序方式：按日期\n请优先采纳我的反馈：' + note
      expect(generations).toEqual(['plan','build'])
      expect(contentRequests).toBe(0)
      expect(contentCalls).toBe(0)
      expect(jobs.map(job => job.kind)).toEqual(['plan','build'])
      expect(jobs[1]?.plan).toBe(plan)
      expect(posts.filter(post => post.kind === 'build')).toEqual([
        expect.objectContaining({ id:jobs[1]!.id, proposalId:jobs[0]!.id, plan }),
      ])
      if (veto) {
        expect(jobs[1]?.notes).toContain('应用内 AI 关闭')
        expect(versions).toHaveLength(0)
        expect(active).toBeNull()
      } else {
        expect(versions).toHaveLength(1)
        expect(active).toMatchObject({ id:versions[0]!.id, contentAI:true })
      }
    } finally {
      await page.close()
      await stop()
      await db.drop(true)
    }
  })
}
