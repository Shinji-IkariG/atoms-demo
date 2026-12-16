import { compose, expect, test } from './session.ts'

test('首页默认先看方案，批准后携带反馈构建首版', async ({ page }) => {
  const instruction = '做一个能保存文字并在重新打开时显示的便签'
  const feedback = '保存后请显示成功提示'
  const jobs: unknown[] = []
  page.on('request', request => {
    if (request.method() === 'POST' && /^\/api\/projects\/[^/]+\/jobs$/.test(new URL(request.url()).pathname)) {
      jobs.push(request.postDataJSON())
    }
  })

  await page.goto('/')
  await compose(page).fill(instruction)
  await page.getByRole('button', { name:'先看方案', exact:true }).click()
  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('目标')
  await expect(dialog).toContainText('输入文字并保存')
  await dialog.getByRole('textbox', { name:'方案反馈' }).fill(feedback)
  expect(jobs).toMatchObject([{ kind:'plan', instruction }])

  await dialog.getByRole('button', { name:'批准并构建' }).click()
  await expect.poll(() => jobs).toMatchObject([
    { kind:'plan', instruction },
    { kind:'build', instruction, plan:expect.stringContaining(feedback) },
  ])
  const preview = page.frameLocator('iframe[title="应用预览"]')
  await expect(preview.getByRole('heading', { name:'测试页' })).toBeVisible()
  await expect(page.getByRole('button', { name:'版本历史' })).toContainText('v1')
})
