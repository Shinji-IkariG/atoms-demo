import { compose, expect, test } from './session.ts'

for (const changed of [false, true]) {
  test('首页丢响应且补查断开，清空刷新后重试' + (changed ? '不同需求' : '相同需求'), async ({ page }) => {
    await page.goto('/')
    const submit = page.getByRole('button', { name: '开始构建', exact: true })
    const attempts: { url: string, id: string }[] = []
    let lookupFailed = false
    await page.route('**/projects/*/jobs', async route => {
      const response = await route.fetch()
      expect(response.ok()).toBeTruthy()
      const url = route.request().url()
      attempts.push({ url, id: route.request().postDataJSON().id })
      if (attempts.length === 1) {
        await page.route(url.replace(/jobs$/, 'workspace'), lookup => {
          lookupFailed = true
          return lookup.abort()
        }, { times: 1 })
        return route.abort()
      }
      return route.fulfill({ response })
    })
    await compose(page).fill('保存文字')
    await submit.click()
    const link = page.getByRole('link', { name: '打开已保存的项目查看进度' })
    await expect(link).toBeVisible()
    expect(lookupFailed).toBe(true)
    const original = await link.getAttribute('href')
    await compose(page).fill('')
    await page.reload()
    await expect(compose(page)).toHaveValue('')
    await compose(page).fill(changed ? '制作计时器' : ' 保存文字 ')
    await submit.click()
    await expect(page).toHaveURL(/\/projects\//)
    expect(attempts).toHaveLength(2)
    if (changed) {
      expect(new URL(page.url()).pathname).not.toBe(original)
      expect(attempts[1]!.id).not.toBe(attempts[0]!.id)
    } else {
      expect(attempts[1]).toEqual(attempts[0])
      expect(new URL(page.url()).pathname).toBe(original)
    }
    const state = await page.request.get(attempts[1]!.url.replace(/jobs$/, 'workspace'))
    expect((await state.json()).jobs).toMatchObject([{ id: attempts[1]!.id }])
  })
}

test('首页已接受后导航中断，清空刷新仍可打开原项目', async ({ page }) => {
  await page.goto('/')
  await compose(page).fill('保存文字')
  await page.route('**/projects/*', route => route.abort('aborted'), { times: 1 })
  await page.getByRole('button', { name: '创建草稿' }).click({ noWaitAfter: true })
  const link = page.getByRole('link', { name: '打开已保存的项目查看进度' })
  await expect(link).toBeVisible()
  await compose(page).fill('')
  await page.reload()
  await expect(compose(page)).toHaveValue('')
  await link.click()
  await expect(page.getByLabel('需求描述')).toHaveValue('保存文字')
  await page.goto('/')
  await expect(compose(page)).toHaveValue('')
  await expect(link).toHaveCount(0)
})
