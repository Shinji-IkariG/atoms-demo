import { compose, expect, test } from './session.ts'

test('嵌套图标定位到对应行按钮，换选和移除同步预览提示', async ({ page, isMobile }) => {
  await page.goto('/')
  await compose(page).fill('数据保存回归')
  await page.getByRole('button', { name:'开始构建' }).click()
  const frame = page.frameLocator('iframe[title="应用预览"]')
  await expect(frame.locator('h1')).toHaveText('测试页')
  await frame.locator('body').evaluate(body => {
    const row = '<li><button id="private"><svg width="36" height="36"><g><path d="M0 0H36V36H0Z"/></g></svg>private</button></li>'
    body.innerHTML = '<ul>' + row.repeat(2) + '</ul>'
  })
  for (const index of [0, 1]) {
    await page.getByTitle('点选元素', { exact:true }).click()
    const icon = frame.locator('path').nth(index)
    if (isMobile) await icon.tap()
    else await icon.click()
    const chip = page.locator('.selection-chip span')
    await expect(chip).toContainText('button')
    const selector = await chip.getAttribute('title')
    expect(selector).toBe(`body > ul > li:nth-of-type(${index + 1}) > button`)
    await expect(frame.locator(selector!)).toHaveCount(1)
    expect(await frame.locator(selector!).evaluate(el => Array.from(document.querySelectorAll("button")).indexOf(el as HTMLButtonElement))).toBe(index)
    if (isMobile) await page.getByRole('button', { name:'工作区', exact:true }).click()
    await expect(page.locator('.inspect-info')).toContainText(selector!)
  }
  await frame.locator('body').evaluate(body => {
    body.innerHTML = '<div></div><private-card data-value="private"><svg width="48" height="48"><circle cx="24" cy="24" r="22"/></svg></private-card>'
  })
  await page.getByTitle('点选元素', { exact:true }).click()
  const circle = frame.locator('circle')
  if (isMobile) await circle.tap()
  else await circle.click()
  await expect(page.locator('.selection-chip span')).toHaveAttribute('title', 'body > :nth-child(2) > svg')
  if (isMobile) await page.getByRole('button', { name:'对话', exact:true }).click()
  await page.getByLabel('移除所选元素').click()
  await expect(page.locator('.inspect-info')).toHaveCount(0)
})
