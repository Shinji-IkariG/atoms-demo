import { serve } from '../../server/http.ts'
import type { StartJob, Workspace } from '../../shared/contracts.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { button, preview } from './manual-session.ts'
import { compose, expect, previewPainted, test } from './session.ts'

test('保存后查看详情报错，重新载入保留草稿，明确发送后在新版复验详情', async ({ page, isMobile }) => {
  const db = await isolated()
  const stop = await serve(db.store, {
    ...fixture,
    async generate(input, signal, started) {
      const result = await fixture.generate(input, signal, started)
      if (!('files' in result)) return result
      // The automatic save check never clicks this secondary action.
      if (input.current) result.files.html = result.files.html.replace('新版', '随手记')
      result.files.html += '<button id="details">查看详情</button><p id="record"></p>'
      result.files.js += `
        document.querySelector('#details').onclick = () => {
          ${input.current
            ? 'document.querySelector("#record").textContent = appStore.get("answer", "")'
            : 'window.addEventListener("error", e => e.preventDefault(), {once:true}); throw Error("details-failure")'}
        }`
      return result
    },
  }, '127.0.0.1', 0, false)
  try {
    const home = 'http://127.0.0.1:' + stop.port
    await page.goto(home)
    await compose(page).fill('制作一个能保存文字并查看详情的记录本')
    const first = page.waitForResponse('**/versions/*/verification')
    await button(page, '开始构建').click()
    const app = preview(page)
    await expect(app.locator('h1')).toHaveText('测试页')
    expect((await first).ok()).toBe(true)
    await previewPainted(page)
    const url = home + '/api' + new URL(page.url()).pathname + '/workspace'
    async function workspace(): Promise<Workspace> {
      const response = await page.request.get(url)
      expect(response.ok()).toBe(true)
      return response.json()
    }

    const value = '蓝色书签'
    await app.getByLabel('待保存').fill(value)
    await app.getByRole('button', { name:'保存' }).click()
    await expect(page.getByText('数据已保存')).toBeVisible()
    const before = await workspace()
    expect(before.data.values).toEqual({ answer:value })
    expect(before.active?.number).toBe(1)

    const posts: StartJob[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/jobs')) posts.push(request.postDataJSON())
    })
    const field = page.getByLabel('继续描述需求')
    const draft = '标题改成随手记'
    if (isMobile) await button(page, '对话').click()
    await field.fill(draft)
    if (isMobile) await button(page, '工作区').click()
    const details = app.getByRole('button', { name:'查看详情' })
    const error = page.getByText(/应用运行时遇到错误/)
    await details.click()
    await expect(error).toBeVisible()
    await button(page, '重新载入').click()
    await expect(error).toHaveCount(0)
    await expect(app.locator('output')).toHaveText(value)
    await previewPainted(page)
    await expect(field).toHaveValue(draft)
    await details.click()
    await expect(error).toBeVisible()
    await button(page, '带到追改').click()
    await expect(field).toBeFocused()
    const suggestion = draft + '\n\n请修复应用运行时出现的错误，保留已有数据。触发错误的操作是（请补充实际操作）：'
    await expect(field).toHaveValue(suggestion)
    const action = '保存后点击查看详情，请显示已保存的文字。'
    await field.press('End')
    await field.pressSequentially(action)
    const instruction = suggestion + action
    await expect(field).toHaveValue(instruction)
    expect((await workspace()).jobs).toEqual(before.jobs)
    expect(posts).toEqual([])

    const second = page.waitForResponse('**/versions/*/verification')
    await button(page, '发送').click()
    await expect(app.locator('h1')).toHaveText('随手记')
    expect((await second).ok()).toBe(true)
    const after = await workspace()
    expect(posts).toEqual([expect.objectContaining({ kind:'build', baseId:before.active!.id, instruction })])
    expect(after.jobs).toHaveLength(2)
    expect(after.jobs[1]).toMatchObject({ id:posts[0]!.id, instruction, status:'complete' })
    expect(after.versions).toHaveLength(2)
    expect(after.active?.number).toBe(2)
    expect(after.data).toEqual(before.data)
    await page.reload()
    await expect(app.locator('output')).toHaveText(value)
    await previewPainted(page)
    await expect(app.locator('#record')).toBeEmpty()
    await details.click()
    await expect(app.locator('#record')).toHaveText(value)
    await expect(error).toHaveCount(0)
  } finally {
    await page.close()
    await stop()
    await db.drop(true)
  }
})
