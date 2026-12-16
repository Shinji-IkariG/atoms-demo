import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { compose, expect, test } from './session.ts'

const appFrame = (p: Page) => p.frameLocator('iframe[title="应用预览"], iframe[title="应用"]')
const appOutput = (p: Page) => appFrame(p).locator('output')
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact:true })
async function buildFixture(page: Page) {
  await page.goto('/')
  await compose(page).fill('数据保存回归')
  await btn(page, '开始构建').click()
  await expect(appFrame(page).locator('h1')).toHaveText('测试页')
}
async function saveAnswer(p: Page, value: string) {
  await appFrame(p).getByLabel('待保存').fill(value)
  const submit = appFrame(p).getByRole('button', { name:'保存', exact:true })
  await submit.click()
}

for (const editor of [false, true]) {
  test(`${editor ? '编辑器' : '独立页'}保存冲突操作尺寸与确认`, async ({ page, context, isMobile }) => {
    await buildFixture(page)
    const [standalone] = await Promise.all([
      context.waitForEvent('page'),
      page.getByRole('link', { name:'在新标签页打开当前应用' }).click(),
    ])
    await expect(appFrame(standalone).locator('h1')).toHaveText('测试页')
    const stale = editor ? page : standalone
    const winner = editor ? standalone : page
    await winner.bringToFront()
    await saveAnswer(winner, '服务器已保存')
    await expect(winner.getByText('数据已保存')).toBeVisible()
    await stale.bringToFront()
    await saveAnswer(stale, '本地暂存')
    const discard = btn(stale, '放弃并重载')
    await expect(discard).toBeVisible()

    for (const width of isMobile ? [390, 320] : [1470]) {
      await stale.setViewportSize({ width, height: 835 })
      for (const size of isMobile ? [0, 20] : [0]) {
        const style = size ? await stale.addStyleTag({
          content: `.save-error, .save-error button { font-size:${size}px !important }`,
        }) : null
        if (size) await expect(discard).toHaveCSS('font-size', `${size}px`)
        const boxes = await stale.locator('.save-error button').evaluateAll(buttons =>
          buttons.map(button => {
            const { left, right, top, bottom, height } = button.getBoundingClientRect()
            const hit = [top + 2, bottom - 2].every(y =>
              document.elementFromPoint((left + right) / 2, y) === button)
            return { left, right, top, bottom, height, hit }
          }))
        expect(boxes).toHaveLength(3)
        for (const [i, box] of boxes.entries()) {
          expect(box.hit).toBe(true)
          expect(box.left).toBeGreaterThanOrEqual(0)
          expect(box.right).toBeLessThanOrEqual(width)
          if (isMobile) expect(box.height).toBeGreaterThanOrEqual(44)
          else expect(box.height).toBeLessThan(32)
          for (const prev of boxes.slice(0, i)) {
            expect(Math.max(box.left - prev.right, box.top - prev.bottom)).toBeGreaterThanOrEqual(8)
          }
        }
        await style?.evaluate(el => el.parentNode?.removeChild(el))
      }
    }

    async function confirmDiscard(action: 'accept' | 'dismiss') {
      await Promise.all([
        stale.waitForEvent('dialog').then(async dialog => {
          await dialog[action]()
          expect(dialog.type()).toBe('confirm')
        }),
        isMobile ? discard.tap() : discard.click(),
      ])
    }
    await confirmDiscard('dismiss')
    const [backup] = await Promise.all([
      stale.waitForEvent('download'),
      btn(stale, '下载暂存').click(),
    ])
    expect(JSON.parse(await readFile(await backup.path(), 'utf8'))).toEqual({ answer:'本地暂存' })
    await confirmDiscard('accept')
    await expect(appOutput(stale)).toHaveText('服务器已保存')
  })
}
