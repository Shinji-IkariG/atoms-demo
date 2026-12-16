import { serve } from '../../server/http.ts'
import type { StartJob, Workspace } from '../../shared/contracts.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, previewPainted, test } from './session.ts'

const proposal = {
  goal:'天文馆用 AI 撰写展品解说', steps:['录入展品','生成解说'],
  checks:['显示展品解说'], storage:'本地保存', limits:[],
  questions:[{ question:'展区', choices:['月球','太阳'] }],
  architecture:{
    audience:'讲解员', modules:['展品','解说'], flow:'按展品生成解说', recovery:'保留原文',
    ai:{ purpose:'撰写解说', input:'展品名称', output:'解说词' },
  },
}

for (const entry of ['方案弹窗','对话卡片']) test(entry + ' · 天文馆明确选择本地逻辑后刷新批准和连续重送均受限，独立草稿仍可使用 AI', async ({ page }) => {
  const db = await isolated()
  const builds:string[] = []
  let contentCalls = 0
  const stop = await serve(db.store, {
    ...fixture,
    async generateContent() {
      contentCalls++
      throw Error('Unexpected content request')
    },
    async generate(input, signal, started) {
      const result = { title:'天文馆', notes:'展品解说', blueprint:proposal }
      if (input.kind === 'plan') {
        await started()
        return result
      }
      builds.push(input.plan ?? '')
      if (builds.length === 3) return {
        ...await fixture.generate(input, signal, started),
        blueprint:{ ...proposal, goal:'手工记录解说', steps:['填写解说','保存解说'], questions:[],
          architecture:{ ...proposal.architecture, flow:'填写后保存', ai:null } },
      }
      await started()
      return {
        ...result, blueprint:{ ...proposal, questions:[] },
        files:{ html:'<main>展品解说</main>', css:'', js:'function describe(input){return window.appAI.generate({instruction:"撰写解说",input})}' },
      }
    },
  }, '127.0.0.1', 0, false)
  try {
    const posts:StartJob[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/jobs')) posts.push(request.postDataJSON())
    })
    const home = 'http://127.0.0.1:' + stop.port
    const review = page.getByRole('dialog', { name:'确认初步方案' })
    const toggle = review.getByRole('checkbox', { name:'只用本地逻辑，不启用应用内 AI' })
    const start = async () => {
      await page.goto(home)
      await compose(page).fill(proposal.goal)
      await page.getByRole('button', { name:'先看方案', exact:true }).click()
      await expect(toggle).toBeVisible()
      await expect(toggle).not.toBeChecked()
      return home + '/api' + new URL(page.url()).pathname + '/workspace'
    }
    const read = async (url:string):Promise<Workspace> => (await page.request.get(url)).json()
    const url = await start()
    const body = '天文馆展品卡片，保留 AI 解说功能'
    const note = '按展区排列\n保留原始记录'
    const plan = body + '\n展区：深空\n请优先采纳我的反馈：' + note +
      '\n本轮只用本地逻辑，不启用应用内 AI。与上述内容冲突时以本项为准。'
    await review.getByText('查看或修改方案全文').click()
    await review.getByLabel('方案正文').fill(body)
    await review.getByLabel('自定义回答 1').fill('深空')
    await review.getByLabel('方案反馈').fill(note)
    await toggle.check()
    await page.reload()
    await expect(toggle).toBeChecked()
    await expect(review.getByLabel('方案正文')).toHaveValue(body)
    await expect(review.getByLabel('自定义回答 1')).toHaveValue('深空')
    await expect(review.getByLabel('方案反馈')).toHaveValue(note)
    if (entry === '对话卡片') {
      await review.getByRole('button', { name:'稍后' }).click()
      await page.getByRole('button', { name:'补充到计划' }).click()
      await page.getByRole('button', { name:'确认构建', exact:true }).click()
    } else {
      await review.getByRole('button', { name:'批准并构建' }).click()
    }
    for (const index of [1,2,3]) {
      const status = index === 3 ? 'complete' : 'failed'
      await expect.poll(async () => (await read(url)).jobs[index]).toMatchObject({ status })
      const { jobs, versions, active } = await read(url)
      const previous = jobs[index - 1]!
      expect(posts[index]).toEqual({
        id:jobs[index]!.id, kind:'build', baseId:null, revision:expect.any(Number), instruction:proposal.goal, plan,
        ...(index === 1 ? { proposalId:previous.id, manualOnly:true } : { retryOf:previous.id }),
      })
      expect(jobs[index]?.plan).toBe(plan)
      expect(builds[index - 1]).toBe(plan)
      if (index === 3) {
        expect(versions).toHaveLength(1)
        expect(active?.id).toBe(versions[0]!.id)
        expect(active?.contentAI).toBeFalsy()
      } else {
        expect(jobs[index]?.notes).toContain('应用内 AI 关闭')
        expect(versions).toHaveLength(0)
        expect(active).toBeNull()
        await page.getByRole('button', { name:'重新发送', exact:true }).click()
      }
    }
    const preview = page.frameLocator('iframe[title="应用预览"]')
    await expect(preview.getByLabel('待保存')).toBeVisible()
    await previewPainted(page)
    await preview.getByLabel('待保存').fill('猎户座星云')
    await preview.getByRole('button', { name:'保存' }).click()
    await expect(preview.locator('output')).toHaveText('猎户座星云')

    const other = await start()
    expect(other).not.toBe(url)
    await expect(review.getByLabel('方案反馈')).toHaveValue('')
    await review.getByRole('button', { name:'月球', exact:true }).click()
    await review.getByRole('button', { name:'批准并构建' }).click()
    await expect.poll(async () => (await read(other)).active?.contentAI).toBe(true)
    expect(posts).toHaveLength(6)
    expect(posts[5]?.plan).not.toContain('本轮只用本地逻辑')
    for (const index of [0,2,3,4,5]) expect(posts[index]).not.toHaveProperty('manualOnly')
    expect(contentCalls).toBe(0)
  } finally {
    await page.close()
    await stop()
    await db.drop(true)
  }
})
