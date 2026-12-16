import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { parseStudio, type StudioConfig } from '../../bridge/studio/spec.ts'
import type { SourceFiles } from '../../shared/contracts.ts'
import { expect, test } from './session.ts'

const config = parseStudio({
  title:'巷口编辑部', subtitle:'脚本与分镜', entity:'品牌', focus:'书店的一天',
  topics:['开门前'], channels:['短视频'], ai:false, calendar:true, insights:false, accent:'#21554a',
  formats:[
    { id:'script', label:'脚本', hint:'说明口播', instruction:'撰写短脚本' },
    { id:'video', label:'分镜', hint:'描述画面', instruction:'每行一镜' },
  ],
})

async function studio(page:Page, format:string) {
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.setViewportSize({ width:320,height:720 })
  const moduleURL = new URL('../../bridge/studio/compile.ts', import.meta.url)
  const { compileStudio }: { compileStudio(input: StudioConfig): SourceFiles } = await import(moduleURL.href)
  // Install the current compiled source as an edit in this test's isolated project.
  const id = randomUUID()
  await page.request.get('/api/projects')
  const source = await page.request.post('/api/projects/from-example', { data:{ id, key:'index' } })
  expect(source.status()).toBe(201)
  const baseId = (await source.json()).project.activeId
  const edit = await page.request.post('/api/projects/' + id + '/edits', {
    data:{ id:randomUUID(), baseId, files:compileStudio(config) },
  })
  expect(edit.status()).toBe(200)
  await page.goto('/projects/' + id + '/preview')
  const app = page.frameLocator('iframe[title="应用预览"]')
  const button = (name:string) => app.getByRole('button', { name, exact:true })
  await app.locator('#start-brand').click()
  await app.locator('#brand-name').fill('巷口书店')
  await app.locator('#brand-save').click()
  await button('写' + format).click()
  await app.getByLabel('稿件标题').fill('开门前')
  const preview = app.getByRole('region', { name:'稿件预览' })
  return { app, button, body:app.getByLabel('正文', { exact:true }), preview,
    progress:preview.getByRole('progressbar', { name:'本镜播放进度' }) }
}

test('编辑脚本其中一镜后即时重算，审定入库并重开仍按正文计时', async ({page}) => {
  const { app, button, body, preview, progress } = await studio(page,'脚本')
  const initial = '镜头 1｜4秒｜画面：门口｜口播：你好\n镜头 2 | 0–3秒 | 画面:书架 | 口播:欢迎'
  await body.fill(initial)
  await expect(preview).toContainText('共 2 镜 · 总时长 7 秒')
  await expect(progress).toHaveAttribute('max','4')
  await expect(preview.locator('.copy')).toHaveText('画面：门口\n口播：你好')
  await expect(preview.locator('.copy strong')).toHaveText('口播：你好')
  const edited = initial.replace('4秒','9秒')
  await body.fill(edited)
  await expect(preview).toContainText('总时长 12 秒')
  await expect(progress).toHaveAttribute('max','9')
  await button('下一镜').click()
  await expect(preview).toContainText('画面:书架')
  await expect(preview).toContainText('播放位置 0:09')
  await expect(progress).toHaveAttribute('max','3')
  await button('审定入库').click()
  await expect(button('打开编辑')).toBeVisible()
  await expect(preview).toContainText('总时长 12 秒')
  await expect(page.getByText('数据已保存')).toBeVisible()
  await page.reload()
  await app.locator('nav [data-page=library]').click()
  await button('查看详情与预览').click()
  await expect(preview).toContainText('总时长 12 秒')
  await expect(progress).toHaveAttribute('max','9')
  await button('打开编辑').click()
  await expect(body).toHaveValue(edited)
  await button('审定入库').click()
  await button('加入日历').click()
  await expect(app.locator('.snapshot')).toHaveText(edited)
  await button('保存排期').click()
  await app.getByText('查看稿件快照', { exact:true }).click()
  await expect(app.locator('.snapshot')).toHaveText(edited)
})

test('分镜长字幕换页共用一镜时长，实测换镜和结束时刻，支持暂停和重播', async ({page,isMobile}) => {
  const { app, button, body, preview, progress } = await studio(page,'分镜')
  const first = '镜头 1｜2秒｜画面：翻书｜口播：' + '清晨书页的声音。'.repeat(26)
  await body.fill(first + '\n镜头 2｜1秒｜画面：合上书｜口播：再见')
  await expect(preview).toContainText('共 2 镜 · 总时长 3 秒')
  await expect(preview.getByRole('slider')).toHaveAttribute('max','2')
  await button('下一页字幕').click()
  await expect(preview).toContainText('字幕 2/')
  await expect(progress).toHaveAttribute('max','2')
  expect(await app.locator('body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button('上一页字幕').click()
  // Observe the real click and visible transitions inside the preview, excluding test-runner latency.
  const observed = await preview.evaluateHandle(el => {
    const times = { change:0, end:0, paged:false }
    el.addEventListener('click', () => {
      const start = performance.now()
      const observer = new MutationObserver(() => {
        const now = performance.now() - start
        if (el.textContent?.includes('字幕 2/')) times.paged = true
        if (!times.change && el.textContent?.includes('画面：合上书')) times.change = now
        if (el.textContent?.includes('预演结束')) { times.end = now; observer.disconnect() }
      })
      observer.observe(el, { childList:true, subtree:true })
    }, { capture:true, once:true })
    return times
  })
  if (isMobile) await button('播放').tap()
  else await button('播放').click()
  await expect(button('重播')).toBeVisible({ timeout:5500 })
  const times = await observed.jsonValue()
  await observed.dispose()
  expect(times.paged).toBe(true)
  expect(times.change).toBeGreaterThanOrEqual(1950)
  expect(times.change).toBeLessThan(2750)
  expect(times.end).toBeGreaterThanOrEqual(2950)
  expect(times.end).toBeLessThan(3900)
  await expect(preview).toContainText('总时长 3 秒')
  await button('重播').click()
  await expect(preview).toContainText('画面：翻书')
  await button('暂停').click()
  await button('继续播放').click()
  await expect(button('暂停')).toBeVisible()
  await body.fill('镜头 1｜5秒｜画面：打烊｜口播：晚安')
  await expect(preview).toContainText('共 1 镜 · 总时长 5 秒')
  await expect(button('播放')).toBeVisible()
})

test('旧稿和错误时长仍可阅读，口播中的时间不当镜长，纠正后移除预计标记', async ({page}) => {
  const { body, preview, progress, button } = await studio(page,'脚本')
  await body.fill('请等 40 秒再来。')
  await expect(preview).toContainText('预计总时长 3 秒')
  for (const value of ['0秒','-1秒','5–3秒','3.5秒','601秒','00:59–00:66','未定']) {
    const line = '镜头 1｜' + value + '｜画面：门口｜口播：请等 40 秒再来。'
    await body.fill(line)
    await expect(preview.locator('.copy')).toHaveText(line)
    await expect(preview).toContainText('预计总时长')
    await expect(preview).toContainText('格式无效')
  }
  await body.fill('镜头 1｜4秒｜画面：门口\n镜头 2｜口播：请等 40 秒再来。')
  await expect(preview).toContainText('共 2 镜 · 预计总时长')
  await expect(preview).toContainText('1 镜未标时长')
  await button('下一镜').click()
  await expect(preview).toContainText('第 2 镜 · 预计')
  await body.fill('镜头 1｜600秒｜画面：远景｜口播：')
  await expect(preview.locator('.copy')).toHaveText('画面：远景')
  await expect(preview).toContainText('总时长 600 秒')
  await body.fill('0–3秒 门口\n3～8秒 推门\n00:08–00:10 书架\n镜头 4｜600秒｜画面：延时')
  await expect(preview).toContainText('共 4 镜 · 总时长 610 秒')
  await expect(preview).not.toContainText('预计')
  await expect(progress).toHaveAttribute('max','3')
  await button('下一镜').click()
  await expect(progress).toHaveAttribute('max','5')
})
