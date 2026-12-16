import type { Page } from '@playwright/test'
import { expect, test } from './session.ts'

async function openReview(page:Page, contentEnabled?:boolean) {
  const id = 'c1158460-e61e-4789-a797-d777512dea67'
  const project = { id, title:'清单', prompt:'制作清单', revision:1, activeId:null, createdAt:1, updatedAt:2 }
  const blueprint = {
    goal:'整理清单', steps:Array.from({ length:6 }, (_,i) => (i+1) + '整理清单内容并保存。'.repeat(9)),
    storage:'本地保存', checks:['可以重开'], limits:[],
    questions:['排序','展示','筛选'].map(question => ({
      question, choices:['A','B','C'].map(letter => letter.repeat(96)),
    })),
  }
  const job = { id:'eadb2542-f5fb-451a-b848-9d8a18760557', projectId:id, kind:'plan', status:'complete',
    instruction:project.prompt, notes:'初步方案', baseId:null, createdAt:Date.now(), events:[], blueprint }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, contentEnabled, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  await page.goto('/projects/' + id)
  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  await expect(dialog.locator('h2')).toBeFocused()
  return dialog
}

test('长方案可从费用栏定位本地选项，只有主动切换才改变选择', async ({ page, isMobile }) => {
  for (const [width,height] of isMobile ? [[320,568],[390,844]] as const : [[1280,720]] as const) {
    await page.setViewportSize({ width,height })
    const dialog = await openReview(page,true)
    const footer = dialog.locator('footer')
    const jump = footer.getByRole('button', { name:'本地选项' })
    const toggle = dialog.getByRole('checkbox')
    await expect(toggle).not.toBeInViewport()
    await expect(footer).toBeInViewport({ ratio:1 })
    await expect(footer.getByText('重拟和构建均使用个人 Codex 额度')).toBeInViewport({ ratio:1 })
    await jump.press('Enter')
    await expect(toggle).toBeFocused()
    await expect(dialog.locator('.manual-only')).toBeInViewport({ ratio:1 })
    await expect(toggle).not.toBeChecked()
    await toggle.press('Space')
    await expect(toggle).toBeChecked()
    await expect(footer.getByText(/仍用 Codex 额度/)).toBeInViewport({ ratio:1 })
    await footer.getByRole('button', { name:'待答 3 题' }).click()
    await expect(dialog.getByRole('group', { name:'排序' })).toBeFocused()
    await jump.click()
    await expect(toggle).toBeFocused()
    await expect(toggle).toBeChecked()
    await expect(footer).toBeInViewport({ ratio:1 })
    expect(await dialog.evaluate(el => [el,...el.querySelectorAll('.review-scroll,footer,fieldset,button')]
      .every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true)
    await toggle.uncheck()
  }
})

test('无本地能力时隐藏本地入口', async ({ page }) => {
  for (const enabled of [false,undefined]) {
    const dialog = await openReview(page,enabled)
    await expect(dialog.getByRole('button', { name:'本地选项' })).toHaveCount(0)
    await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  }
})
