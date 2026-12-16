import { compose, expect, test } from './session.ts'

for (const [key, title] of [['editorial', '品牌GEO创作工作台'], ['repair', '社区维修站'], ['drafts', '社区活动文案台'], ['explain', '说明书问答'], ['cups', '陶杯验收簿'], ['index', '发稿清单']] as const) {
  test(title + '仅在选择后创建副本，响应丢失可重试', async ({ page }) => {
    if (key === 'index') await page.setViewportSize({ width: 360, height: 480 })
    const requests: { id: string, key: string }[] = []
    await page.route('**/api/health', route => route.fulfill({
      json: { provider:'local', availability:'ready', generation:true },
    }))
    await page.route('**/api/projects/from-example', route => {
      expect(route.request().method()).toBe('POST')
      const input = route.request().postDataJSON()
      requests.push(input)
      if (key === 'drafts' && requests.length === 1) return route.abort()
      return route.fulfill({ status: requests.length === 1 ? 201 : 200, json:{ project:{ id:input.id, title } } })
    })
    await page.route('**/projects/*', route => route.request().isNavigationRequest()
      ? route.fulfill({ contentType:'text/html', body:'<main>项目</main>' }) : route.fallback())
    await page.goto('/')
    const entry = page.getByRole('button', { name:'试用已生成应用' })
    const plan = page.getByRole('button', { name:'帮我理清需求' })
    await compose(page).fill('保留我的草稿')
    await plan.click()
    await entry.click()
    const dialog = page.getByRole('dialog', { name:'试用已生成应用' })
    await expect(dialog).toContainText('不消耗构建次数')
    await expect(dialog.locator('.quick-choice')).toHaveCount(6)
    await expect(dialog).toContainText('每次调用 AI 都需你确认')
    await expect(dialog).toContainText('无需模型')
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientWidth <= innerWidth)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(requests).toHaveLength(0)
    await entry.click()
    const choice = dialog.getByRole('button', { name:new RegExp(title) })
    await choice.click()
    if (key === 'drafts') {
      await expect(dialog.getByRole('alert')).toContainText('重试')
      await page.reload()
      await entry.click()
      await choice.click()
    }
    await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
    const input = { key, id:new URL(page.url()).pathname.split('/')[2] }
    expect(requests).toEqual(key === 'drafts' ? [input, input] : [input])
    await page.goto('/')
    await expect(compose(page)).toHaveValue('保留我的草稿')
    await expect(plan).toHaveAttribute('aria-pressed', 'true')
  })
}

test('禁用生成时隐藏试用入口', async ({ page }) => {
  await page.route('**/api/health', route => route.fulfill({
    json:{ provider:'disabled', generation:false, availability:'disabled' },
  }))
  await page.goto('/')
  await expect(page.locator('.connection-warning')).toContainText('未启用')
  await expect(page.getByRole('button', { name:'试用已生成应用' })).toHaveCount(0)
})
