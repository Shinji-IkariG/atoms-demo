import { readFile } from 'node:fs/promises'
import { button, preview, test } from './manual-session.ts'
import { expect, previewPainted } from './session.ts'

test('同名工单分别修正和取消修改，恢复旧版后保留最新数据和修订号', async ({ page, manualURL }) => {
  test.setTimeout(30000)
  const click = (name:string) => button(page,name).click()
  await page.goto(manualURL)
  await page.getByRole('button',{ name:'试用已生成应用' }).click()
  await page.getByRole('dialog').getByRole('button',{ name:/社区维修站/ }).click()
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
  const url = manualURL + '/api' + new URL(page.url()).pathname + '/workspace'
  async function data() {
    const response = await page.request.get(url)
    expect(response.ok()).toBe(true)
    return (await response.json()).data
  }
  const app = preview(page)
  const device = '台灯'
  const fault = app.locator('#fault')
  const rows = app.locator('#records article')
  const row = (number:number) => rows.filter({ hasText:'WX-000' + number })
  async function verify(first:string) {
    await expect(rows).toHaveCount(2)
    await expect(rows.locator('.deviceName')).toHaveText([device,device])
    await expect(row(1).locator('p')).toHaveText(first)
    await expect(row(2).locator('p')).toHaveText('底座松动')
    await previewPainted(page)
  }
  async function save(detail:string) {
    await fault.fill(detail)
    const saved = page.waitForResponse(r => r.url().endsWith('/data') && r.request().method() === 'PUT')
    await app.locator('#saveOrder').click()
    expect((await saved).status()).toBe(200)
    await expect(fault).toHaveValue('')
  }
  await previewPainted(page)
  const initial = await data()
  for (const detail of ['灯光闪烁','底座松动']) {
    await app.locator('#device').fill(device)
    await save(detail)
  }
  await page.reload()
  await verify('灯光闪烁')
  const original = await data()
  expect(original.revision).toBe(initial.revision + 2)
  const [second,first] = original.values.repairDesk.orders
  expect(first).toMatchObject({ id:expect.any(String), number:1, device, fault:'灯光闪烁' })
  expect(second).toMatchObject({ id:expect.any(String), number:2, device, fault:'底座松动' })
  expect(first.id).not.toBe(second.id)

  await click('代码')
  await click('style.css')
  await page.getByLabel('源代码').press('Control+End')
  await page.keyboard.insertText('\n#records { --edition: revised; }')
  await click('保存版本')
  await expect(button(page,'版本历史')).toContainText('v2')
  const edition = () => app.locator('#records').evaluate(el => getComputedStyle(el).getPropertyValue('--edition').trim())
  await expect.poll(edition).toBe('revised')
  await verify('灯光闪烁')
  await row(1).getByRole('button',{ name:/修改/ }).click()
  await expect(fault).toHaveValue('灯光闪烁')
  await save('开关接触不良')
  await row(2).getByRole('button',{ name:/修改/ }).click()
  await expect(fault).toHaveValue('底座松动')
  await fault.fill('待放弃的修改')
  await app.getByRole('button',{ name:'取消修改' }).click()
  await expect(fault).toHaveValue('')
  await verify('开关接触不良')
  const latest = await data()
  expect(latest).toEqual({
    revision:original.revision + 1,
    values:{ repairDesk:{ ...original.values.repairDesk, orders:[
      second, { ...first, fault:'开关接触不良', updated:expect.any(String) },
    ] } },
  })

  await page.reload()
  await verify('开关接触不良')
  expect(await edition()).toBe('revised')
  await click('版本历史')
  await page.getByRole('dialog').getByText('版本 1',{ exact:true }).click()
  await click('恢复此版')
  const [file] = await Promise.all([page.waitForEvent('download'),click('导出当前数据')])
  expect(JSON.parse(await readFile(await file.path(),'utf8'))).toEqual(latest.values)
  await click('确认恢复')
  await expect(button(page,'版本历史')).toContainText('v1')
  await verify('开关接触不良')
  await page.reload()
  await verify('开关接触不良')
  expect(await edition()).toBe('')
  expect(await data()).toEqual(latest)
})
