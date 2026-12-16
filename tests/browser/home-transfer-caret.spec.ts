import { compose, expect, test } from './session.ts'

test('示例填入后立即全选，延迟帧不会把替换变成追加', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 520 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  const field = compose(page)
  await button('体验社区维修站').click()
  await button('需求与方案').click()
  const prompt = await page.locator('blockquote').innerText()
  // Hold only frames scheduled by the transfer until the user has selected all.
  await button('填入首页').evaluate(async (el: HTMLButtonElement) => {
    const original = window.requestAnimationFrame
    const frames: FrameRequestCallback[] = []
    window.requestAnimationFrame = callback => frames.push(callback)
    try {
      el.click()
      await Promise.resolve()
      const input = document.querySelector<HTMLTextAreaElement>('#new')!
      input.focus()
      input.select()
    } finally {
      window.requestAnimationFrame = original
    }
    for (const callback of frames) callback(performance.now())
  })
  await expect(field).toHaveValue(prompt)
  await page.keyboard.insertText('新内容')
  await expect(field).toHaveValue('新内容')
  await field.press('Home')
  await page.keyboard.insertText('编辑')
  await expect(field).toHaveValue('编辑新内容')
  await expect(field).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('追加示例后聚焦末尾并滚动，再次填入不重复', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 520 })
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.goto('/')
  const field = compose(page)
  const draft = '草稿\n'.repeat(30)
  await field.fill(draft)
  for (const action of ['追加到首页草稿', '回到已有需求']) {
    await click('体验社区维修站')
    await click('需求与方案')
    const prompt = await page.locator('blockquote').innerText()
    await click(action)
    await expect(field).toHaveValue(draft + prompt)
    await expect(field).toBeFocused()
    await expect(field).toBeInViewport()
    expect(await field.evaluate((input: HTMLTextAreaElement) =>
      input.selectionStart === input.value.length && input.scrollTop > 0 &&
      input.scrollHeight - input.clientHeight - input.scrollTop <= 1)).toBe(true)
  }
})
