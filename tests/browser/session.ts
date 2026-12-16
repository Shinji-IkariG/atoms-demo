import { test as base, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

export const test = base.extend<{ watch: void }>({
  watch: [async ({ context }, use, info) => {
    const errors: string[] = []
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)))
    context.on('console', msg => {
      if (msg.type() !== 'error') return
      if (info.title.includes('冲突') && /409/.test(msg.text())) return
      if (info.title.includes('重试') && /net::ERR_FAILED/.test(msg.text())) return
      errors.push(msg.text())
    })
    context.on('request', req => {
      if (new URL(req.url()).hostname !== '127.0.0.1') errors.push('Unexpected external request')
    })
    await use()
    expect(errors).toEqual([])
  }, { auto: true }],
})

export const compose = (page: Page) => page.getByRole('textbox', { name: '描述你的想法' })

export { expect }
