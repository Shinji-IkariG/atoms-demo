import { serve } from '../../server/http.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

test('服务端 API 计费与成品能力分开说明，可在批准前改为手动方案', async ({ page, isMobile }) => {
  const db = await isolated()
  const calls: string[] = []
  const stop = await serve(db.store, {
    ...fixture, mode:'service',
    async generate(input, _signal, started) {
      const manual = input.kind === 'build' || input.instruction.includes('改为手动输入')
      const blueprint = {
        goal:manual ? '手动填写摘要' : '自动摘要', steps:['填写笔记'], storage:'本地', checks:['查看摘要'], limits:[], questions:[],
        architecture:{ audience:'读者', modules:['笔记'], flow:'填写并保存', recovery:'保留草稿',
          ai:manual ? null : { purpose:'整理', input:'笔记', output:'摘要' } },
      }
      if (input.kind === 'build') return { ...await fixture.generate(input, _signal, started), blueprint }
      await started()
      calls.push(input.instruction)
      return { title:'笔记', notes:'整理笔记', blueprint }
    },
  }, '127.0.0.1', 0, false)
  try {
    let health = 0
    page.on('request', r => { if (r.url().endsWith('/api/health')) health++ })
    await page.goto('http://127.0.0.1:' + stop.port)
    const button = (name:string) => page.getByRole('button', { name, exact:true })
    await expect(page.locator('main')).toContainText('服务端配置的 API 密钥')
    if (isMobile) await button('打开菜单').click()
    await button('使用帮助').click()
    const help = page.getByRole('dialog', { name:'使用帮助' })
    await expect(help).toContainText('API 提供方')
    await expect(help).toContainText('无法实时调用 AI')
    await expect(help).not.toContainText('个人用量')
    await help.getByRole('button', { name:'关闭' }).click()
    if (isMobile) await button('关闭菜单').click()
    await compose(page).fill('整理笔记')
    await button('先看方案').click()
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    const warning = dialog.getByText(/原方案依赖应用内 AI，当前无法调用/)
    await expect(warning).toBeInViewport({ ratio:1 })
    await expect(button('批准并构建')).toBeInViewport({ ratio:1 })
    await expect(dialog).toContainText('模型调用费用')
    await expect(dialog).not.toContainText(/个人 Codex|每次调用前/)
    await dialog.getByLabel('方案反馈').fill('改为手动输入')
    await button('按反馈重拟').click()
    await expect(dialog).toContainText('手动填写摘要')
    await expect(warning).toHaveCount(0)
    await button('稍后').click()
    await expect(page.locator('.plan-card')).toContainText('成品当前无法调用应用内 AI')
    await expect(page.locator('.plan-card')).not.toContainText('个人 Codex')
    expect(calls).toHaveLength(2)
    expect(health).toBe(1)
    await button('确认构建').click()
    const preview = page.frameLocator('iframe[title=应用预览]')
    await preview.getByLabel('待保存').fill('手写摘要')
    await preview.getByText('保存').click()
    await expect(preview.locator('output')).toHaveText('手写摘要')
    await page.goto('http://127.0.0.1:' + stop.port + '/projects')
    await button('按需求新建').click()
    const rethink = page.getByRole('dialog', { name:'按需求新建' })
    await expect(rethink).toContainText('服务端配置的 API 密钥')
    await expect(rethink).not.toContainText('个人 Codex')
  } finally {
    await page.close()
    await stop()
    await db.drop(true)
  }
})
