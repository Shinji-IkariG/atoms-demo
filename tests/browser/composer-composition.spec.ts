import type { Locator } from '@playwright/test'
import { compose, expect, test } from './session.ts'

test('新计划与追改在连续组合输入和粘贴后只发送一次完整内容', async ({ page, isMobile }) => {
  const client = await page.context().newCDPSession(page)
  const jobs: string[] = []
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/jobs')) {
      jobs.push(request.postDataJSON().instruction)
    }
  })

  async function enter(field: Locator, prefix: string) {
    const before = jobs.length
    if (isMobile) await field.tap()
    else await field.click()
    await expect(field).toBeFocused()
    await page.keyboard.insertText(prefix)
    for (const [text, candidate] of [['qing', '清'], ['dan', '单']] as const) {
      await client.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
      await expect(field).toHaveValue(prefix + text)
      // The IME consumes the default key action while selecting a candidate.
      for (const ctrlKey of [false, true]) {
        if (ctrlKey) await page.keyboard.down('Control')
        await field.evaluate(element => {
          element.addEventListener('keydown', event => {
            if (event instanceof KeyboardEvent && event.key === 'Enter' && event.isComposing) {
              event.preventDefault()
            }
          }, { once: true })
        })
        await page.keyboard.press('Enter')
        if (ctrlKey) await page.keyboard.up('Control')
        await expect(field).toHaveValue(prefix + text)
      }
      await client.send('Input.insertText', { text: candidate })
      prefix += candidate
      await expect(field).toHaveValue(prefix)
      await expect(field).toBeFocused()
    }
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('支持搜索')
    await page.keyboard.press('Shift+Home')
    await page.keyboard.press('Control+x')
    await expect(field).toHaveValue(prefix + '\n')
    await page.keyboard.press('Control+v')
    const expected = prefix + '\n支持搜索'
    await expect(field).toHaveValue(expected)
    expect(jobs).toHaveLength(before)
    await page.keyboard.press('Control+Enter')
    await expect(page.locator('.request p').last()).toHaveText(expected)
    expect(jobs.slice(before)).toEqual([expected])
  }

  await page.goto('/')
  await enter(compose(page), '创建读书')
  await page.getByRole('button', { name: '批准并构建' }).click()
  await expect(page.locator('iframe[title="应用预览"]')).toBeVisible()
  if (isMobile) await page.getByRole('button', { name: '对话', exact: true }).tap()
  await enter(page.getByRole('textbox', { name: '继续描述需求' }), '增加收藏')
})
