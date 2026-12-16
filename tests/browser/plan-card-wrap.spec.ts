import { expect, test } from './session.ts'

test('方案卡片长选项完整换行，单击后重开保留选择', async ({ page, isMobile }) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const project = { id, title:'清单', prompt:'清单', revision:1, activeId:null, createdAt:1, updatedAt:2 }
  const long = 'WWWProject'.repeat(9)
  const blueprint = { goal:'管理清单', steps:['添加'], checks:['可添加'], storage:'本地', limits:[],
    architecture:{ audience:'用户', modules:['清单'], flow:'添加条目', recovery:'重试添加', ai:null },
    questions:[{ question:'清单名称', choices:[long,'默认名称'] }] }
  const job = { id:'a', kind:'plan', status:'complete', instruction:'清单', notes:'计划', baseId:null, createdAt:1, events:[], blueprint }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  const card = page.locator('.plan-card')
  const choice = card.getByRole('button', { name:long, exact:true })
  const later = page.getByRole('dialog').getByRole('button', { name:'稍后' })
  const widths: [number, number] = isMobile ? [320,360] : [768,1470]
  await page.setViewportSize({ width:widths[0], height:800 })
  await page.goto('/projects/' + id)
  await later.click()
  await expect(choice).toBeVisible()
  async function checkLayout() {
    for (const width of widths) {
      await page.setViewportSize({ width, height:800 })
      for (const area of [choice, card]) {
        expect(await area.evaluate(el => el.scrollWidth - el.clientWidth), String(width)).toBeLessThanOrEqual(1)
      }
      const short = card.getByRole('button', { name:'默认名称' })
      expect(await choice.evaluate(el => el.clientHeight)).toBeGreaterThan(await short.evaluate(el => el.clientHeight))
    }
  }
  await checkLayout()
  await choice.click()
  await expect(choice).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await later.click()
  await expect(choice).toHaveAttribute('aria-pressed', 'true')
  await expect(card.getByLabel('自定义答案 1')).toHaveValue(long)
  await checkLayout()
})
