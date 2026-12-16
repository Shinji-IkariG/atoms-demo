import type { Workspace } from '../../shared/contracts.ts'
import { compose, expect, test } from './session.ts'

for (const phase of ['保存后停止', '保存中停止', '保存中失败']) {
  test(phase + '保留原版输入，重开追改后旧预览不能回写', async ({ page, isMobile }) => {
    test.setTimeout(30000)
    const button = (name:string) => page.getByRole('button', { name, exact:true })
    async function panel(name:'对话' | '工作区') {
      if (isMobile) await button(name).click()
    }
    const frame = page.frameLocator('iframe[title="应用预览"]')
    const input = frame.getByLabel('待保存')
    const output = frame.locator('output')
    async function save(value:string) {
      await input.fill(value)
      await input.press('Enter')
      await expect(output).toHaveText(value)
    }
    async function revise(text:string) {
      await panel('对话')
      const prompt = page.getByLabel('继续描述需求')
      await prompt.fill(text)
      await prompt.press('Control+Enter')
    }
    await page.goto('/')
    await compose(page).fill('创建表单')
    await button('开始构建').click()
    await expect(frame.locator('h1')).toHaveText('测试页')
    const url = '/api' + new URL(page.url()).pathname + '/workspace'
    async function read():Promise<Workspace> {
      const response = await page.request.get(url)
      expect(response.ok()).toBe(true)
      return response.json()
    }
    const writes:string[] = []
    page.on('request', req => {
      if (req.method() === 'PUT' && req.url().endsWith('/data')) writes.push(req.postDataJSON().versionId)
    })
    await save('第一笔')
    await expect(page.getByText('数据已保存')).toBeVisible()
    const original = await read()
    const id = original.project.activeId
    expect(original.data.values).toEqual({ answer:'第一笔' })

    const fails = phase === '保存中失败'
    const start = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    // Hold the fast failure fixture until the original preview has submitted.
    if (fails) await page.route('**/api/projects/*/jobs', async route => {
      await start.promise
      await route.continue()
    })
    await page.route('**/api/projects/*/data', async route => {
      await release.promise
      await route.continue()
    })
    const expected = { revision:original.data.revision + 1, values:{ answer:'第二笔' } }
    try {
      const job = page.waitForRequest('**/api/projects/*/jobs')
      await revise(fails ? '错误测试' : '停止测试')
      const jobId = (await job).postDataJSON().id
      const status = async () => (await read()).jobs.find(j => j.id === jobId)?.status
      if (!fails) await expect.poll(status).toBe('running')
      await panel('工作区')
      const put = page.waitForResponse('**/api/projects/*/data')
      await save('第二笔')
      await expect.poll(() => writes.length).toBe(2)
      await input.fill('未提交')
      if (phase === '保存后停止') {
        release.resolve()
        await expect.poll(async () => (await read()).data).toEqual(expected)
      }
      await panel('对话')
      if (fails) start.resolve()
      else await button('停止').click()
      await expect.poll(status).toBe(fails ? 'failed' : 'stopped')
      await expect(button('停止')).toHaveCount(0)
      if (phase !== '保存后停止') expect((await read()).data).toEqual(original.data)
      release.resolve()
      expect((await put).ok()).toBe(true)
      await panel('工作区')
      await expect(input).toHaveValue('未提交')
      await expect(output).toHaveText('第二笔')
      const ended = await read()
      expect(ended.project.activeId).toBe(id)
      expect(ended.versions.map(v => v.id)).toEqual([id])
      expect(ended.data).toEqual(expected)
    } finally {
      start.resolve()
      release.resolve()
    }

    await page.reload()
    await panel('工作区')
    await expect(output).toHaveText('第二笔')
    await expect(input).toHaveValue('')
    await input.fill('保留草稿')
    await revise('更新标题')
    await expect(page.getByRole('alert')).toContainText('请先复制未保存的输入')
    await panel('工作区')
    await expect(input).toHaveValue('保留草稿')
    await input.press('Enter')
    await expect(output).toHaveText('保留草稿')
    await button('返回当前').click()
    await expect(frame.locator('h1')).toHaveText('新版')
    await expect(output).toHaveText('第二笔')
    const latest = await read()
    expect(latest.project.activeId).not.toBe(id)
    expect(latest.data).toEqual(expected)
    expect(writes).toEqual([id, id])
  })
}
