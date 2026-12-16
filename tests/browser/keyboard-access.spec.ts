import { randomUUID } from 'node:crypto'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './session.ts'

async function savedCopy(page:Page) {
  await page.goto('/projects')
  await expect(page.getByText('还没有项目', { exact:true })).toBeVisible()
  const root = '/api/projects'
  const id = randomUUID(), first = randomUUID(), copy = randomUUID()
  async function post(path:string, data:object) {
    const response = await page.request.post(root + path, { data })
    expect(response.ok()).toBeTruthy()
  }
  await post('', { id, prompt:'表单' })
  await post('/' + id + '/jobs', { id:first, kind:'build', instruction:'表单', baseId:null })
  await expect.poll(async () => (await (await page.request.get(root + '/' + id + '/jobs/' + first)).json()).status).toBe('complete')
  await post('/' + id + '/versions/' + first + '/fork', { id:copy, title:'表单副本', revision:2, dataRevision:null })
  const { active } = await (await page.request.get(root + '/' + copy + '/workspace')).json()
  await post('/' + copy + '/edits', { id:randomUUID(), baseId:active.id,
    files:{ html:'<h1>新版</h1>', css:'', js:'' } })
  await page.reload()
}

test('键盘打开副本、对比版本、取消恢复并继续编辑', async ({ page }) => {
  test.setTimeout(30000)
  await savedCopy(page)
  const writes:string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/api/projects/') && request.method() !== 'GET' && !path.endsWith('/verification')) writes.push(path)
  })
  const press = (key:string) => page.keyboard.press(key)
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  async function tabTo(target:Locator) {
    await expect(target).toBeVisible()
    for (let i = 0; i < 60; i++) {
      if (await target.evaluate(el => el.matches(':focus'))) break
      await press('Tab')
    }
    await expect(target).toBeFocused()
    await expect(target).toBeInViewport()
  }
  await tabTo(page.getByRole('link', { name:/打开项目 表单副本/ }))
  await press('Enter')
  const history = button('版本历史')
  await tabTo(history)
  await press('Enter')
  const dialog = page.getByRole('dialog', { name:'查看历史版本' })
  await expect(dialog.getByRole('button', { name:'关闭版本历史' })).toBeFocused()
  await press('Tab')
  await expect(dialog.getByRole('searchbox', { name:'查找版本' })).toBeFocused()
  await press('Tab')
  const current = dialog.getByRole('button', { name:/版本 2.*当前/ })
  const old = dialog.getByRole('button', { name:/版本 1.*预览/ })
  await expect(current).toBeFocused()
  await press('ArrowDown')
  await expect(old).toBeFocused()
  await press('ArrowUp')
  await expect(current).toBeFocused()
  await press('ArrowDown')
  await press('Tab')
  await expect(button('从 v1 新建项目')).toBeFocused()
  await press('Tab')
  await expect(button('与当前版对比')).toBeFocused()
  await press('Enter')
  await expect(dialog.getByRole('region', { name:'版本对比' })).toContainText('从 v2 恢复到 v1')
  await expect(button('收起对比')).toBeFocused()
  await press('Escape')
  await expect(history).toBeFocused()
  await press('Enter')
  await tabTo(old)
  await press('Enter')
  const restore = button('恢复此版')
  await expect(history).toBeFocused()
  await tabTo(restore)
  await press('Enter')
  const confirm = page.getByRole('dialog', { name:'恢复版本' })
  await tabTo(confirm.getByRole('button', { name:'取消' }))
  await press('Enter')
  await expect(restore).toBeFocused()
  await tabTo(button('返回当前'))
  await press('Enter')
  await expect(restore).toBeHidden()
  if (await page.locator('.mobile-modes').isVisible()) {
    await tabTo(button('对话'))
    await press('Enter')
  }
  await tabTo(page.getByRole('textbox', { name:'继续描述需求' }))
  await expect(history).toHaveText(/v2/)
  expect(writes).toEqual([])
})
