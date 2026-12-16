import { compose, expect, test } from './session.ts'

for (const instruction of ['等待补充', '错误测试']) {
  test('批准后可追溯方案和反馈 · ' + instruction, async ({ page, isMobile }) => {
    test.setTimeout(30000)
    if (isMobile) await page.setViewportSize({ width:320, height:780 })
    await page.goto('/')
    await compose(page).fill(instruction)
    await page.getByRole('button', { name:'先看方案', exact:true }).click()
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    const feedback = '保存后提示成功' + 'a'.repeat(500)
    await dialog.getByLabel('方案反馈').fill(feedback, { timeout:8000 })
    const trace = page.locator('.approval-trace')
    await expect(trace).toHaveCount(0)
    const request = page.waitForRequest('**/projects/*/jobs')
    await dialog.getByRole('button', { name:'批准并构建' }).click()
    const body = (await request).postDataJSON()
    expect(body.instruction).toBe(instruction)
    expect(body.plan).toContain(feedback)
    if (instruction === '等待补充') {
      const progress = page.locator('.work-progress')
      await expect(progress).toContainText('正在按已批准的方案生成应用代码')
      await expect(progress).toContainText(/已用 \d+ 秒/)
      await expect(page.locator('.approval-excerpt')).toContainText('输入文字并保存')
      await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页', { timeout:7500 })
      if (isMobile) await page.getByRole('button', { name:'对话', exact:true }).click()
      await expect(page.getByText(/可在预览中试用/)).toBeVisible()
    } else {
      await expect(page.locator('.job-issue')).toContainText('重新发送会沿用已批准的方案')
      await expect(page.getByRole('button', { name:'重新发送', exact:true })).toBeEnabled()
    }
    await expect(trace.getByText('已批准')).toBeVisible()
    await trace.getByText('按计划构建', { exact:true }).click()
    await expect(trace.locator('p')).toHaveText([body.plan, instruction])
    await expect(trace.locator('p').first()).toBeVisible()
    expect(await page.locator('.thread').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await expect(page.locator('.turn').last().locator('.steps summary')).toContainText('执行记录')
  })
}
