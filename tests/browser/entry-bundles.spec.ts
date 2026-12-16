import { compose, expect, test } from './session.ts'

test('首页跳过编辑器，详情并行加载分包和数据，分包失败可重试', async ({ page }) => {
  test.skip(process.env.E2E_DEV === '1', '仅检查正式构建的分包')
  const assets: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/assets/')) assets.push(path)
  })
  await page.goto('/')
  await expect(page.getByText('风格灵感')).toBeVisible()
  expect(assets.filter(path => path.startsWith('/assets/Editor-'))).toEqual([])

  const workspace = page.waitForRequest('**/workspace')
  const editor = page.waitForRequest('**/assets/Editor-*.js')
  // Neither request can finish until both have started.
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route('**/workspace', async route => {
    await pending
    await route.continue()
  }, { times: 1 })
  await page.route('**/assets/Editor-*.js', async route => {
    await pending
    await route.abort()
  }, { times: 1 })
  await compose(page).fill('保存测试')
  await page.getByRole('button', { name: '创建草稿' }).click()
  try {
    await Promise.all([workspace, editor])
    await expect(page.getByText('正在载入项目…')).toBeVisible()
  } finally {
    release()
  }
  await expect(page.getByRole('alert')).toContainText('编辑器加载失败')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByRole('textbox', { name: '需求描述' })).toHaveValue('保存测试')
})
