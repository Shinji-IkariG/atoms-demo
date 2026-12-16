import { compose, expect, test } from './session.ts'

test('正式构建支持首页、项目列表、项目刷新和独立预览深链', async ({ page }) => {
  expect((await page.goto('/'))?.status()).toBe(200)
  await compose(page).fill('保存测试')
  await page.getByRole('button', { name:'开始构建' }).click()
  const heading = page.frameLocator('iframe[title="应用预览"]').locator('h1')
  await expect(heading).toHaveText('测试页')
  const project = new URL(page.url()).pathname
  expect(project).toMatch(/^\/projects\/[a-f\d-]+$/i)
  expect((await page.reload())?.status()).toBe(200)
  await expect(heading).toHaveText('测试页')
  expect((await page.goto('/projects'))?.status()).toBe(200)
  await expect(page.locator(`a[aria-label^="打开项目"][href="${project}"]`)).toBeVisible()
  expect((await page.goto(project + '/preview'))?.status()).toBe(200)
  await expect(page.locator('main.standalone')).toBeVisible()
  await expect(heading).toHaveText('测试页')
})

test('隐藏路径和未注册路由返回 404', async ({ request }) => {
  for (const path of ['/.hidden', '/assets/%2ehidden/index.html', '/unknown', '/projects/example/unknown']) {
    expect((await request.get(path)).status(), path).toBe(404)
  }
})
