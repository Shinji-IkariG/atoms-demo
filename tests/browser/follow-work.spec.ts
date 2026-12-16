import { compose, expect, test } from './session.ts'

test('主动查看数据后，后台完成保留标签、焦点与草稿', async ({ page, isMobile }) => {
  await page.goto('/')
  await compose(page).fill('输入测试')
  await page.getByLabel('开始构建').click()
  await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页')
  const chat = page.getByRole('button', { name:'对话', exact:true })
  if (isMobile) await chat.click()
  const draft = page.getByLabel('继续描述需求')
  await draft.fill('等待补充')
  await draft.press('Control+Enter')
  const follow = page.getByRole('switch', { name:'跟随智能体' })
  await expect(follow).toBeChecked()
  await expect(page.locator('.follow-work')).toContainText('等待补充')
  if (isMobile) await page.locator('.mobile-modes').getByText('工作区').click()
  const data = page.locator('.stage-tabs').getByText('数据')
  await data.click()
  await expect(follow).not.toBeChecked()
  await follow.click()
  await expect(follow).toBeChecked()
  await follow.click()
  if (isMobile) await chat.click()
  await draft.fill('稍后继续')
  await expect(follow).toHaveCount(0, { timeout:7500 })
  await expect(draft).toBeFocused()
  await expect(draft).toHaveValue('稍后继续')
  if (isMobile) await page.locator('.mobile-modes').getByText('工作区').click()
  await expect(data).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.versions')).toContainText('v2')
})

for (const mode of ['默认跟随', '停止跟随']) {
  test(`${mode}时保留预览输入，旧版操作不会写入新版`, async ({ page, isMobile }) => {
    await page.goto('/')
    await compose(page).fill('输入测试')
    await page.getByLabel('开始构建').click()
    const frame = page.frameLocator('iframe[title="应用预览"]')
    await expect(frame.locator('h1')).toHaveText('测试页')
    const input = frame.getByLabel('待保存')
    // Opening the mobile workspace during a build pauses following.
    if (isMobile && mode === '默认跟随') await input.fill('还没写完')
    if (isMobile) await page.getByRole('button', { name:'对话', exact:true }).click()
    const draft = page.getByLabel('继续描述需求')
    await draft.fill('等待补充')
    await draft.press('Control+Enter')
    const follow = page.getByRole('switch', { name:'跟随智能体' })
    await expect(follow).toBeChecked()
    if (mode === '停止跟随') {
      await follow.click()
      if (isMobile) await page.locator('.mobile-modes').getByText('工作区').click()
      await expect(follow).not.toBeChecked()
      await input.fill('还没写完')
      if (isMobile) await page.getByRole('button', { name:'对话', exact:true }).click()
    } else {
      if (!isMobile) await input.fill('还没写完')
      await expect(follow).toBeChecked()
    }
    await expect(page.getByRole('alert')).toContainText('请先复制未保存的输入', { timeout:7500 })
    if (isMobile) await page.locator('.mobile-modes').getByText('工作区').click()
    await expect(input).toHaveValue('还没写完')
    if (!isMobile) await expect(input).toBeFocused()
    await expect(page.locator('.past-note')).toContainText('操作不会保存')
    const writes: string[] = []
    page.on('request', request => {
      if (request.method() === 'PUT' && request.url().endsWith('/data')) writes.push(request.url())
    })
    await frame.getByRole('button', { name:'保存', exact:true }).click()
    await expect(frame.locator('output')).toHaveText('还没写完')
    await page.getByRole('button', { name:'返回当前', exact:true }).click()
    await expect(frame.locator('h1')).toHaveText('新版')
    await expect(frame.locator('output')).toBeEmpty()
    expect(writes).toEqual([])
  })
}

for (const mode of ['保存后快速编辑', '另一表单未提交', '无关写入与伪提交', '超出容量', '保存后停止跟随']) {
  test(mode + '时保留原预览', async ({ page, isMobile }) => {
    await page.goto('/')
    await compose(page).fill('输入测试')
    await page.getByLabel('开始构建').click()
    const frame = page.frameLocator('iframe[title="应用预览"]')
    const input = frame.getByLabel('待保存')
    await expect(frame.locator('h1')).toHaveText('测试页')
    if (mode === '另一表单未提交') {
      await input.evaluate(el => el.closest('main')!.insertAdjacentHTML('beforeend',
        '<form><input aria-label="其他表单"></form>'))
      await frame.getByLabel('其他表单').fill('草稿')
    }
    await input.fill('第一笔')
    if (mode === '无关写入与伪提交') {
      await input.evaluate(el => {
        const form = el.closest('form')!
        const store = Reflect.get(window, 'appStore')
        store.set('theme', 'dark')
        form.dispatchEvent(new SubmitEvent('submit', { bubbles:true }))
        form.requestSubmit()
        form.querySelector('button')!.click()
      })
    } else {
      if (mode === '超出容量') {
        await input.evaluate(el => {
          el.closest('form')!.onsubmit = () => {
            // Exercise the sandbox limit without using the input as data.
            const store = Reflect.get(window, 'appStore')
            store.set('theme', 'light')
            store.set('large', 'x'.repeat(100001))
          }
        })
      }
      await input.press('Enter')
      if (mode === '保存后快速编辑') await input.pressSequentially('abc')
    }
    await expect(page.getByText(mode === '超出容量' ? /数据已超过/ : '数据已保存')).toBeVisible()
    if (isMobile) await page.getByRole('button', { name:'对话', exact:true }).click()
    const draft = page.getByLabel('继续描述需求')
    await draft.fill(mode === '保存后停止跟随' ? '等待补充' : '更新标题')
    await draft.press('Control+Enter')
    if (mode === '保存后停止跟随') await page.getByRole('switch', { name:'跟随智能体' }).click()
    await expect(page.locator('.past-note')).toContainText('操作不会保存', { timeout:7500 })
    await expect(frame.locator('h1')).toHaveText('测试页')
    if (mode === '另一表单未提交') await expect(frame.getByLabel('其他表单')).toHaveValue('草稿')
    if (mode === '保存后快速编辑') await expect(input).toHaveValue('第一笔abc')
  })
}

test('回车提交并确认保存后正常跟随', async ({ page, isMobile }) => {
  await page.goto('/')
  await compose(page).fill('输入测试')
  await page.getByLabel('开始构建').click()
  const frame = page.frameLocator('iframe[title="应用预览"]')
  const input = frame.getByLabel('待保存')
  await input.fill('键盘提交')
  await input.press('Enter')
  await expect(page.getByText('数据已保存')).toBeVisible()
  if (isMobile) await page.getByRole('button', { name:'对话', exact:true }).click()
  const draft = page.getByLabel('继续描述需求')
  await draft.fill('更新标题')
  await draft.press('Control+Enter')
  await expect(frame.locator('h1')).toHaveText('新版')
  await expect(frame.locator('output')).toHaveText('键盘提交')
})
