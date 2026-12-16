import { compose, expect, test } from './session.ts'

test('点选标题并保存为 v2，标签和 & 按普通文字显示且无需再次调用模型', async ({ page, isMobile }) => {
  const button = (name: string) => page.getByRole('button', { name, exact:true })
  await page.goto('/')
  await compose(page).fill('数据保存回归')
  await button('开始构建').click()
  const heading = page.frameLocator('iframe[title="应用预览"]').locator('h1')
  await expect(heading).toHaveText('测试页')

  const modelRequests: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (request.method() === 'POST' && /\/api\/projects\/[^/]+\/(jobs|versions\/[^/]+\/content)$/.test(path)) {
      modelRequests.push(path)
    }
  })

  await page.getByTitle('点选元素', { exact:true }).click()
  if (isMobile) await heading.tap()
  else await heading.click()
  await expect(page.locator('.selection-chip')).toContainText('h1')
  await button('修改这段文字').click()
  const input = page.getByLabel('所选静态文字', { exact:true })
  await expect(input).toHaveValue('测试页')
  const replacement = '<b>标题</b> & 副标题'
  await input.fill(replacement)
  await button('暂存文字到代码').click()
  await expect(page.getByLabel('源代码')).toBeVisible()
  await button('保存版本').click()
  await expect(button('版本历史')).toContainText('v2')
  await expect(heading).toBeVisible()
  await expect(heading).toHaveText(replacement)
  await expect(heading.locator('b')).toHaveCount(0)
  expect(modelRequests).toEqual([])
})

test('同级标题调序后保留对话点选，禁止替换另一条原文', async ({ page, isMobile }) => {
  await page.goto('/')
  await compose(page).fill('数据保存回归')
  await page.getByRole('button',{ name:'开始构建' }).click()
  const frame = page.frameLocator('iframe[title="应用预览"]')
  const title = frame.locator('h1')
  await expect(title).toHaveText('测试页')
  await page.getByRole('button',{ name:'代码', exact:true }).click()
  await page.getByLabel('源代码').press('Control+Home')
  await page.keyboard.insertText('<h1>甲</h1><h1>乙</h1>')
  await page.getByRole('button',{ name:'保存版本' }).click()
  await expect(title).toHaveCount(3)
  await title.nth(1).evaluate(el => el.parentElement!.prepend(el))
  await expect(title.first()).toHaveText('乙')
  await page.getByTitle('点选元素',{ exact:true }).click()
  if (isMobile) await title.first().tap()
  else await title.first().click()
  await expect(page.locator('.selection-chip')).toContainText('h1')
  await expect(page.getByRole('button',{ name:'微调样式' })).toBeVisible()
  await expect(page.getByRole('button',{ name:'修改这段文字' })).toHaveCount(0)
})
