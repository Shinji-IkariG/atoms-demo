import { compose, expect, test } from './session.ts'

for (const kind of ['plan', 'build'] as const) {
  const review = kind === 'plan'
  test('重新打开草稿，保存最新需求后' + (review ? '先看方案' : '直接构建'), async ({ page }, info) => {
    await page.goto('/')
    await compose(page).fill('便签')
    await page.getByRole('button', { name:'创建草稿' }).click()
    const prompt = page.getByRole('textbox', { name:'需求描述' })
    await expect(prompt).toHaveValue('便签')
    const path = new URL(page.url()).pathname
    const id = path.split('/').at(-1)!
    await page.evaluate(id => sessionStorage.setItem('draft:review-' + id, 'false'), id)
    await page.reload()
    if (info.project.name === 'mobile') await page.setViewportSize({ width:320, height:640 })
    const title = '我的便签'
    const instruction = '输入文字并保存，重新打开时显示已保存的便签'
    await page.getByLabel('项目名称').fill(title)
    await prompt.fill(instruction)
    const plan = page.getByRole('button', { name:'先看方案', exact:true })
    const direct = page.getByRole('button', { name:'直接构建', exact:true })
    await expect(plan).toHaveText('先看方案')
    await expect(plan).toHaveClass(/primary/)
    await expect(direct).toHaveText('直接构建')
    await expect(direct).toHaveClass(/tool/)
    expect(await page.locator('.brief').evaluate(el => el.scrollWidth <= el.clientWidth &&
      document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

    const jobs: unknown[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api' + path + '/jobs')
        jobs.push(request.postDataJSON())
    })
    await (review ? plan : direct).click()
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    if (review) await expect(dialog).toBeVisible()
    else {
      await expect(page.getByRole('button', { name:'版本历史' })).toContainText('v1')
      await expect(dialog).toBeHidden()
    }
    expect(jobs).toMatchObject([{ kind, instruction }])
    const workspace = await (await page.request.get('/api' + path + '/workspace')).json()
    expect(workspace.project).toMatchObject({ title, prompt:instruction })
    expect(workspace.versions).toHaveLength(review ? 0 : 1)
  })
}
