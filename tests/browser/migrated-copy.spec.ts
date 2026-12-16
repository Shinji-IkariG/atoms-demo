import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { compose, expect, previewPainted, test } from './session.ts'

test('换键补默认字段后保留原记录，旧版预览不能覆盖数据，恢复仅切换代码', async ({ page, request }) => {
  test.setTimeout(30000)
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  const app = page.frameLocator('iframe[title="应用预览"]')
  const input = app.getByLabel('待保存')
  async function backup(label:string) {
    const [file] = await Promise.all([page.waitForEvent('download'), button(label).click()])
    return JSON.parse(await readFile(await file.path(), 'utf8'))
  }

  await page.goto('/')
  await compose(page).fill('重开保存')
  const checked = page.waitForResponse('**/versions/*/verification')
  await button('开始构建').click()
  await checked
  await previewPainted(page)
  const answer = '记录-' + randomUUID()
  await input.fill(answer)
  await input.press('Enter')
  await expect(page.getByText('数据已保存')).toBeVisible()
  const root = '/api' + new URL(page.url()).pathname
  const workspace = async () => (await page.request.get(root + '/workspace')).json()
  const { active, data } = await workspace()
  expect(data.values).toEqual({ answer })
  await button('数据').click()
  await expect(page.getByText(/同一项目的各个版本共用数据/)).toBeVisible()
  expect(await backup('导出 JSON')).toEqual({ answer })

  const files = {
    html:'<h1>新版</h1><output></output>', css:'',
    js:`const old = appStore.get("answer","")
        const record = appStore.get("record",null)
        if (old && !record) appStore.set("record",{text:old,done:false})
        if (old) appStore.set("answer","")
        document.querySelector("output").textContent = appStore.get("record",{}).text`,
  }
  const edit = await page.request.post(root + '/edits', { data:{ id:randomUUID(), baseId:active.id, files } })
  expect(edit.ok()).toBeTruthy()
  const migrated = { revision:data.revision + 1, values:{ answer, record:{ text:answer, done:false } } }
  for (let load = 0; load < 2; load++) {
    await page.reload()
    await expect(app.locator('h1')).toHaveText('新版')
    await expect(app.locator('output')).toHaveText(answer)
    await expect(page.getByText(/已阻止应用在加载时改写原有数据/)).toBeVisible()
    await expect.poll(async () => (await workspace()).data).toEqual(migrated)
  }

  expect((await request.get('/api/projects')).status()).toBe(200)
  const denied = await request.get(root + '/workspace')
  expect(denied.status()).toBe(404)
  expect(await denied.text()).not.toContain(answer)

  const writes:string[] = []
  page.on('request', req => {
    if (req.method() === 'PUT' && req.url().endsWith('/data')) writes.push(req.url())
  })
  await button('版本历史').click()
  await page.locator('.history-entry').filter({ hasText:'版本 1' }).click()
  await expect(app.locator('output')).toHaveText(answer)
  await previewPainted(page)
  await input.fill('历史预览试写')
  await input.press('Enter')
  await expect(app.locator('output')).toHaveText('历史预览试写')
  await button('恢复此版').click()
  const dialog = page.getByRole('dialog', { name:'恢复版本' })
  await expect(dialog.getByText(/应用数据保持最新，旧代码可能无法识别新的字段。建议先备份数据/)).toBeVisible()
  await expect(dialog.getByText(/备份只包含导出时已保存的数据/)).toBeVisible()
  expect(await backup('导出当前数据')).toEqual(migrated.values)
  await button('确认恢复').click()
  await expect(page.locator('.past-note')).toHaveCount(0)
  await expect(app.locator('output')).toHaveText(answer)
  expect((await workspace()).data).toEqual(migrated)
  expect(writes).toEqual([])
})
