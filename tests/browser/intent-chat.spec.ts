import { randomUUID } from 'node:crypto'
import { compose, expect, test } from './session.ts'

for (const kind of ['build','plan','legacy']) {
  test('确认前保留计划，确认后只传最终内容 ' + kind, async ({ page, isMobile }) => {
    if (isMobile) await page.setViewportSize({ width:320, height:780 })
    const posts:unknown[] = []
    page.on('request', r => {
      if (r.method() === 'POST' && r.url().endsWith('/jobs')) posts.push(r.postDataJSON())
    })
    await page.goto('/')
    await compose(page).fill('测试计划')
    await page.getByRole('button', { name:'创建草稿' }).click()
    await expect(page.getByLabel('需求描述')).toBeVisible()
    const id = randomUUID()
    await page.route('**/api/projects/*/workspace', async route => {
      const response = await route.fetch()
      const json = await response.json()
      if (!json.jobs.length) json.jobs.push({
        id, kind:kind === 'legacy' ? 'plan' : kind, instruction:'调整列表', selection:'#list',
        baseId:null, status:'complete', notes:'旧计划', createdAt:Date.now(), events:[], plan:null,
        blueprint:kind === 'legacy' ? null : {
          goal:'原目标', steps:['添加'], storage:'本地', limits:[], checks:['可添加'],
          questions:kind === 'build' ? [
            { question:'排序', choices:['时间','名称'] }, { question:'分类', choices:['标签','目录'] },
          ] : [],
        },
      })
      await route.fulfill({ response, json })
    })
    await page.reload()
    const editor = page.getByLabel('编辑计划')
    const confirm = page.getByRole('button', { name:'确认构建' })
    const extra = page.getByLabel('继续描述需求')
    await expect(editor).toHaveValue(kind === 'legacy' ? '旧计划' : /原目标/)
    await editor.fill('新目标')
    if (kind === 'build') {
      await page.getByRole('button', { name:'时间', exact:true }).click()
      await expect(confirm).toBeDisabled()
      await page.getByLabel('自定义答案 2').fill('按颜色')
    }
    await expect(confirm).toBeEnabled()
    if (kind === 'build') {
      await extra.fill('长'.repeat(6001))
      await expect(page.getByRole('alert')).toContainText('6000')
      await expect(page.getByRole('button', { name:'补充到计划' })).toBeDisabled()
      await page.getByRole('button', { name:'放弃计划' }).click()
      await extra.fill('独立草稿')
      await page.getByRole('button', { name:'恢复计划和补充' }).click()
      await expect(extra).toHaveValue('长'.repeat(6001))
    }
    await extra.fill('补充内容')
    await page.reload()
    await expect(extra).toHaveValue('补充内容')
    await expect(confirm).toBeDisabled()
    if (kind === 'build') {
      await page.getByRole('button', { name:'放弃计划' }).click()
      await expect(extra).toHaveValue('独立草稿')
      await page.getByRole('button', { name:'恢复计划和补充' }).click()
      await expect(page.getByText('有未发送的草稿', { exact:true })).toBeVisible()
      const bring = page.getByRole('button', { name:'带入草稿' })
      await bring.click()
      await bring.click()
      await expect(extra).toHaveValue('补充内容\n\n独立草稿')
      await extra.fill('补充内容')
      await extra.press('Control+Enter')
    } else await page.getByRole('button', { name:'补充到计划' }).click()
    await expect(editor).toHaveValue('新目标\n补充内容')
    expect(await page.locator('.thread').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(posts).toEqual([])
    const accepted = page.waitForResponse('**/api/projects/*/jobs')
    await confirm.click()
    expect((await accepted).ok()).toBe(true)
    expect(posts).toEqual([expect.objectContaining({
      kind:'build', instruction:'调整列表', selection:'#list', baseId:null,
      plan:'新目标\n补充内容' + (kind === 'build' ? '\n排序：时间\n分类：按颜色' : ''),
    })])
  })
}
