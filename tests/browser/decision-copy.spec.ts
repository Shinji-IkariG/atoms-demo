import { compose, expect, test } from './session.ts'

test('切换创作模式和查看帮助不提交需求', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:640 })
  const writes: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (request.method() === 'POST' && path.startsWith('/api/projects')) writes.push(path)
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole('button', { name, exact:true })
  const build = button('创作模式，当前为构建')
  const modes = page.getByRole('group', { name:'选择创作模式' })
  await compose(page).fill('记录开支')
  await compose(page).press('Enter')
  await build.press('Enter')
  await expect(modes).toContainText('先看方案，可修改或一键批准并构建')
  await expect(modes).toContainText('生成计划，逐项编辑并回答问题，确认后再构建')
  await expect(button('先看方案')).toBeEnabled()
  await expect(button('开始构建')).toHaveText('直接构建')
  await expect(modes).toBeInViewport({ ratio:1 })
  await page.keyboard.press('Tab')
  await page.keyboard.press('Escape')
  await expect(modes).toBeHidden()
  await expect(build).toBeFocused()
  await build.click()
  await modes.getByRole('button', { name:/^计划/ }).click()
  await expect(button('生成计划')).toBeEnabled()
  await button('创作模式，当前为计划').click()
  await modes.getByRole('button', { name:/^构建/ }).click()
  await expect(button('开始构建')).toBeEnabled()
  await expect(button('存为草稿（创建草稿）')).toBeVisible()
  if (isMobile) await button('打开菜单').click()
  await button('使用帮助').click()
  const help = page.getByRole('dialog', { name:'使用帮助' })
  for (const text of ['UTF-8', '不调用 AI', '可能先提问', '确认后再构建', '计划和追问都不会创建版本',
    '成功保存代码', '应用数据不会回退', '自动检查', '亲自试用', '个人用量', '请勿输入密钥', 'Cookie 过期']) {
    await expect(help).toContainText(text)
  }
  expect(await help.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  const last = help.locator('p').last()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport({ ratio:1 })
  await help.getByRole('button', { name:'关闭' }).click()
  await expect(help).toBeHidden()
  await expect(compose(page)).toHaveValue('记录开支\n')
  expect(writes).toEqual([])
})
