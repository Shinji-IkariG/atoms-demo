import { expect, test } from '@playwright/test'
import { compose } from './session.ts'

for (const status of [401, 403]) test(`列表和健康检查均返回 ${status} 时一次重试同步恢复`, async ({ page }) => {
  const errors: string[] = []
  const writes: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' && !message.text().includes('Failed to load resource: the server responded with a status of ' + status)) errors.push(message.text())
  })
  page.on('request', request => {
    if (request.method() !== 'GET') writes.push(request.method())
  })
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const calls = { projects:0, health:0 }
  await page.route(/\/api\/(projects|health)$/, async route => {
    const key = route.request().url().endsWith('/health') ? 'health' : 'projects'
    if (++calls[key] === 1) return route.fulfill({ status, body:'gateway' })
    await gate
    await route.continue()
  })
  await page.goto('/')
  await compose(page).fill('清单')
  const retry = page.getByRole('alert').getByRole('button', { name:'重试' })
  await retry.click()
  await retry.evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
  await expect(retry).toBeDisabled()
  await expect.poll(() => calls).toEqual({ projects:2, health:2 })
  release()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('button', { name:'先看方案', exact:true })).toBeEnabled()
  await expect(compose(page)).toHaveValue('清单')
  expect(calls).toEqual({ projects:2, health:2 })
  expect(writes).toEqual([])
  expect(errors).toEqual([])
})
