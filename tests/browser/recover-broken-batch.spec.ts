import { readFile } from 'node:fs/promises'
import { compose, expect, test } from './session.ts'

test('损坏暂存只加载已保存数据，其他完整暂存发生冲突后仍可下载和重试', async ({ page }) => {
  await page.goto('/')
  await compose(page).fill('保存测试')
  await page.getByRole('button', { name:'开始构建' }).click()
  const frame = page.frameLocator('iframe[title="应用预览"]')
  await expect(frame.locator('h1')).toHaveText('测试页')
  async function save(value: string) {
    await frame.getByLabel('待保存').fill(value)
    await frame.getByRole('button', { name:'保存', exact:true }).click()
  }
  await save('已保存')
  await expect(page.getByText('数据已保存')).toBeVisible()
  const path = '**/api/projects/*/data'
  await page.route(path, route => route.abort('failed'))
  await save('待恢复')
  const warning = page.locator('.save-error')
  await expect(warning).toBeVisible()
  await page.unroute(path)
  const key = 'draft:writes-' + new URL(page.url()).pathname.split('/').pop()
  const original = await page.evaluate(key => sessionStorage.getItem(key), key)
  expect(original).toBeTruthy()
  const { first } = JSON.parse(original!)
  const other = 'draft:writes-' + crypto.randomUUID()
  await page.evaluate(({ key, raw }) => sessionStorage.setItem(key, raw), { key:other, raw:original! })
  const writes: unknown[] = []
  page.on('request', request => {
    if (request.method() === 'PUT' && request.url().endsWith('/data')) writes.push(request.postDataJSON())
  })
  await page.addInitScript(() => {
    window.alert = message => { document.body.dataset.notice = message }
  })
  const nested = (levels: number) => '['.repeat(levels) + '0' + ']'.repeat(levels)
  // Queue field names remain valid inside user data, including at the depth limit.
  const latest = { changed:JSON.parse(nested(63)), first:[null, false, 1e300] }
  await page.evaluate(({ key, raw }) => sessionStorage.setItem(key, raw), { key, raw:JSON.stringify({ first, latest }) })
  await page.reload()
  const [download] = await Promise.all([page.waitForEvent('download'), warning.getByRole('button', { name:'下载暂存' }).click()])
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toEqual(latest)
  for (const raw of [
    '{}', '{',
    JSON.stringify({ first, changed:{ answer:'新值' } }),
    JSON.stringify({ first:{ ...first, extra:true } }),
    JSON.stringify({ first:{ ...first, revision:2147483648 } }),
    JSON.stringify({ first, build:'invalid' }),
    JSON.stringify({ first, latest:{ answer:'测'.repeat(34_000) } }),
    `{"first":${JSON.stringify(first)},"latest":{"items":[1e400]}}`,
    `{"first":${JSON.stringify(first)},"latest":{"items":${nested(64)}}}`,
    `{"first":{"versionId":"${first.versionId}","revision":0,"values":{"items":${nested(5000)}}}}`,
    JSON.stringify({ first:{ ...first, values:undefined }, latest:{ answer:'残缺' } }),
    JSON.stringify({ first, latest:[], conflict:true }),
  ]) {
    await page.evaluate(({ key, raw }) => sessionStorage.setItem(key, raw), { key, raw })
    await page.reload()
    await expect(frame.locator('output')).toHaveText('已保存')
    await expect(page.locator('body')).toHaveAttribute('data-notice', /暂存损坏.*只能加载服务器已保存的数据/)
    await expect(warning).toHaveCount(0)
    expect(await page.evaluate(key => sessionStorage.getItem(key), key)).toBe(raw)
    expect(await page.evaluate(key => sessionStorage.getItem(key), other)).toBe(original)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  expect(writes).toEqual([])
  await save('新记录')
  await expect(page.getByText('数据已保存')).toBeVisible()
  expect(writes).toEqual([expect.objectContaining({ values:{ answer:'新记录' } })])
  await page.evaluate(({ key, other }) => sessionStorage.setItem(key, sessionStorage.getItem(other)!), { key, other })
  await page.reload()
  const [file] = await Promise.all([page.waitForEvent('download'), warning.getByRole('button', { name:'下载暂存' }).click()])
  expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toEqual({ answer:'待恢复' })
  const [response] = await Promise.all([
    page.waitForResponse(res => res.request().method() === 'PUT' && res.url().endsWith('/data')),
    warning.getByText('仍要重试').click(),
  ])
  expect(response.status()).toBe(409)
  await expect(warning).toContainText('旧版更改无法直接写入')
})
