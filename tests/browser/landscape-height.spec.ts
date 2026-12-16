import { compose, expect, previewPainted, test } from './session.ts'

test('独立预览返回后可以切换对话、代码和全屏', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:568, height:320 })
  await page.goto('/')
  await compose(page).fill('数据保存回归')
  await page.getByRole('button', { name:'开始构建' }).click()
  await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页')
  const [editor] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByRole('link', { name:'在新标签页打开当前应用' }).click(),
  ])
  await expect(editor.getByText('返回编辑')).toBeVisible()
  await page.close()
  if (isMobile) await editor.setViewportSize({ width:568, height:320 })
  await editor.getByText('返回编辑').click()
  const frame = editor.locator('iframe[title="应用预览"]')
  await expect(frame).toBeVisible()
  const button = (name: string) => editor.getByRole('button', { name, exact:true })
  const sizes: [number, number][] = isMobile ? [[568,320], [320,640], [390,844]] : [[1470,835]]
  for (const [width, height] of sizes) {
    await editor.setViewportSize({ width, height })
    await expect(frame).toBeVisible()
    const previewHeight = await frame.evaluate(node => node.clientHeight)
    expect(previewHeight).toBeGreaterThanOrEqual(height - (height === 320 ? 90 : 180))
    const actions = editor.locator('.studio-nav :is(a,button):visible, .stage-nav button:visible')
    for (const action of await actions.all()) {
      await expect(action).toBeInViewport({ ratio:0.99 })
      if (await action.isEnabled()) await action.click({ trial:true })
    }
    await editor.getByTitle('全屏工作区').click()
    await expect(editor.getByTitle('退出全屏')).toBeInViewport()
    await editor.getByTitle('退出全屏').click()
    if (isMobile) {
      await expect(editor.getByTitle('全屏工作区')).toBeInViewport()
      await previewPainted(editor)
      await button('对话').tap()
      await expect(button('对话')).toHaveAttribute('aria-pressed','true')
      await expect(editor.getByLabel('继续描述需求')).toBeInViewport()
      await button('工作区').tap()
      await expect(button('工作区')).toHaveAttribute('aria-pressed','true')
      await previewPainted(editor)
    }
    await button('代码').click()
    await expect(editor.getByLabel('源代码')).toBeInViewport()
    await button('预览').click()
    await expect(frame).toBeVisible()
  }
})
