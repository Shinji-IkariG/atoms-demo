import { expect, previewPainted } from './session.ts'
import { button, preview, test } from './manual-session.ts'

for (const title of ['发稿清单','社区活动文案台']) {
  test(title+'的两个副本与同需求草稿跨会话重开后各自独立',async({page,manualURL,browser,isMobile})=>{
    test.setTimeout(45000)
    const app = preview(page)
    const create = async () => {
      await page.goto(manualURL)
      await page.getByRole('button', { name:/^空白副本（\d+），试用已生成应用$/ }).click()
      await page.getByRole('dialog').getByRole('button',{name:new RegExp(title)}).click()
      await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
      await expect(app.locator('body')).toContainText(title)
      await previewPainted(page)
      return new URL(page.url()).pathname
    }
    const second = await create()
    const first = await create()
    expect(second).not.toBe(first)
    if (title==='发稿清单') {
      await app.locator('#title').fill('春季读书会')
      await app.locator('#date').fill('2028-04-01')
    } else {
      await app.locator('#headline').fill('春季读书会')
      await app.locator('#copy').fill('请带一本喜欢的书')
    }
    const saved = page.waitForResponse(r=>r.url().endsWith('/data') && r.request().method()==='PUT')
    await app.locator('#save').click()
    expect((await saved).status()).toBe(200)
    await expect(app.locator('#records')).toContainText('春季读书会')

    await button(page,'代码').click()
    await button(page,'style.css').click()
    await page.getByLabel('源代码').press('Control+End')
    await page.keyboard.insertText('\nbody { --edition: spring; }')
    await button(page,'保存版本').click()
    await expect(button(page,'版本历史')).toContainText('v2')

    // Match by destination even when both cards have identical visible titles.
    const reopen = async (path:string,edited:boolean,version:number) => {
      await page.goto(manualURL+'/projects')
      await page.locator(`.card a[href="${path}"]`).click()
      await expect(button(page,'版本历史')).toContainText('v'+version)
      await expect(app.locator('body')).toContainText(title)
      await previewPainted(page)
      const records = app.locator('#records')
      await expect(records).toBeAttached()
      if (edited) await expect(records).toContainText('春季读书会')
      else await expect(records).not.toContainText('春季读书会')
      expect(await app.locator('body').evaluate(el=>getComputedStyle(el).getPropertyValue('--edition').trim()))
        .toBe(version===2?'spring':'')
    }
    await reopen(second,false,1)
    await reopen(first,true,2)
    await button(page,'版本历史').click()
    await page.getByRole('dialog').getByText('版本 1',{exact:true}).click()
    await button(page,'恢复此版').click()
    const restore = page.getByRole('dialog',{ name:'恢复版本' })
    await expect(restore).toBeVisible()
    await previewPainted(page)
    const confirm = restore.getByRole('button',{ name:'确认恢复', exact:true })
    if (isMobile) await confirm.tap()
    else await confirm.click()
    await expect(restore).toBeHidden()
    await expect(button(page,'版本历史')).toContainText('v1')
    const fromVersion = button(page,'按需求新建')
    if (isMobile) {
      await previewPainted(page)
      await button(page,'记录').tap()
      await expect(fromVersion).toBeVisible()
      await previewPainted(page)
      await fromVersion.tap()
    } else await fromVersion.click()
    const dialog = page.getByRole('dialog',{name:'按需求新建'})
    await expect(dialog).toBeVisible()
    const prompt = await dialog.getByLabel('新项目需求').inputValue()
    expect(prompt.trim()).not.toBe('')
    await button(page,'创建需求草稿').click()
    await expect(dialog.getByRole('status')).toContainText('需求草稿已保存')
    const draft = await dialog.getByRole('link',{name:'打开新项目'}).getAttribute('href')
    expect([first,second]).not.toContain(draft)

    const fresh = await browser.newPage({viewport:page.viewportSize(),isMobile})
    try {
      await fresh.goto(manualURL+'/projects')
      await expect(fresh.getByText('还没有项目',{exact:true})).toBeVisible()
      await expect(fresh.locator('.card')).toHaveCount(0)
    } finally {
      await fresh.close()
    }
    await page.goto(manualURL+'/projects')
    await expect(page.locator('.card')).toHaveCount(3)
    await page.locator(`.card a[href="${draft}"]`).click()
    await expect(page.getByLabel('需求描述')).toHaveValue(prompt)
    await expect(page.locator('iframe[title="应用预览"]')).toHaveCount(0)
    await reopen(first,true,1)
    await button(page,'版本历史').click()
    await expect(page.getByRole('dialog').getByText('版本 2',{exact:true})).toBeVisible()
    await reopen(second,false,1)
    await button(page,'版本历史').click()
    await expect(page.getByRole('dialog').getByText('版本 1',{exact:true})).toBeVisible()
    await expect(page.getByRole('dialog').getByText('版本 2',{exact:true})).toHaveCount(0)
  })
}
