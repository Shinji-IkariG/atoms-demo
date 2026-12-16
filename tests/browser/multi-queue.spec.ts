import { compose, expect, test } from './session.ts'

test('五条待发送可调整顺序，刷新保留，只有队首经手动确认发送', async ({page}) => {
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  const draft = page.getByLabel('继续描述需求')
  const rows = button('编辑待发送需求')
  const requests:string[] = []
  page.on('request', req => {
    if (req.method() === 'POST' && req.url().endsWith('/jobs')) requests.push(req.postDataJSON().instruction)
  })
  await page.goto('/')
  await compose(page).fill('停止测试')
  await button('开始构建').click()
  await expect(button('停止')).toBeVisible()
  for (const text of ['甲','乙','丙','丁','戊']) {
    await draft.fill(text)
    await button('加入待发送').click()
    if (text === '甲') {
      await page.reload()
      await expect(rows).toHaveText('甲')
    }
  }
  await draft.fill('独立草稿')
  await draft.press('Control+Enter')
  await expect(rows).toHaveCount(5)
  await expect(draft).toHaveValue('独立草稿')
  await page.getByTitle('上移', {exact:true}).nth(1).click()
  await page.getByTitle('下移', {exact:true}).nth(1).click()
  await rows.nth(1).click()
  await page.getByRole('dialog').getByLabel('待发送内容').fill('修改丙')
  await button('保存修改').click()
  await page.getByTitle('移除待发送需求').last().click()
  await page.reload()
  await expect(rows).toHaveText(['乙','修改丙','甲','丁'])
  await button('停止').click()
  const first = button('作为首版发送第 1 条')
  await expect(first).toBeEnabled()
  expect(requests).toEqual(['停止测试'])
  await first.click()
  await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页')
  if (await page.locator('.mobile-modes').isVisible()) await button('对话').click()
  await expect(rows).toHaveText(['修改丙','甲','丁'])
  await expect(draft).toHaveValue('独立草稿')
  await expect(button('基于 v1 发送第 1 条')).toBeEnabled()
  expect(requests).toEqual(['停止测试','乙'])
})
