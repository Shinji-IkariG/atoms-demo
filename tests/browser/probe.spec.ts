import { compose, expect, test } from './session.ts'

for (const [name, file, code, expected] of [
  ['重开备份后清空原键', 'main.js', ';if(output.textContent){appStore.set("recent",output.textContent);appStore.set("answer","")}', 'lost'],
  ['重开备份并保留原键', 'main.js', ';if(output.textContent)appStore.set("recent",output.textContent)', 'pass'],
  ['重开回显后清空', 'main.js', ';if(output.textContent)appStore.set("answer","")', 'lost'],
  ['重开清空再写回', 'main.js', ';if(output.textContent){appStore.set("answer","");appStore.set("answer",output.textContent)}', 'lost'],
  ['手机按钮忽略触控', 'style.css', '@media(max-width:400px){form button{pointer-events:none}}', 'blocked'],
  ['手机按钮被遮挡', 'style.css', '@media(max-width:400px){form:after{content:"";position:fixed;inset:0}}', 'blocked'],
  ['按钮可滚动到视口', 'style.css', 'form button{display:block;margin-top:1200px}', 'pass'],
] as const) {
  test(name, async ({ page }) => {
    const button = (name:string) => page.getByRole('button', { name, exact:true })
    const row = (text:string) => page.locator('.result-row').filter({ hasText:text })
    const writes:string[] = []
    page.on('request', req => {
      if (req.method() === 'PUT' && req.url().endsWith('/data')) writes.push(req.url())
    })
    await page.goto('/')
    await compose(page).fill('重开保存')
    const first = page.waitForResponse('**/versions/*/verification')
    await button('开始构建').click()
    await first
    if (await page.locator('.mobile-modes').isVisible()) await button('工作区').click()
    await button('代码').click()
    await button(file).click()
    await page.getByLabel('源代码').press('Control+End')
    await page.keyboard.insertText(code)
    const saved = page.waitForResponse('**/versions/*/verification')
    await button('保存版本').click()
    const report = await (await saved).json()
    expect(report).toMatchObject({
      checker:2, reopen:expected === 'lost' ? 'not-retained' : 'ok',
      desktop:{ result:'ok' },
      mobile:expected === 'blocked' ? { result:'disabled', step:2 } : { result:'ok' },
    })
    await button('检查').click()
    await expect(row('桌面 1024 × 720')).toContainText('3 步通过')
    await expect(row('手机 360 × 780')).toContainText(expected === 'blocked' ? '第 2 步操作目标不可用' : '3 步通过')
    if (expected === 'lost') await expect(row('重开验证')).toContainText('记录可能已迁移，请再次重开核对')
    expect(writes).toEqual([])
  })
}
