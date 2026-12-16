import { serve } from '../../server/http.ts'
import type { ContentBrief } from '../../shared/content.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, previewPainted, test } from './session.ts'

test('同题改写与跨品牌再创作只向模型发送逐次确认的资料', async ({ page }) => {
  test.setTimeout(45000)
  page.setDefaultTimeout(5000)
  const url = new URL('../../bridge/studio/delivery.ts', import.meta.url)
  const { studioBuild }: typeof import('../../bridge/studio/delivery.ts') = await import(url.href)
  const build = studioBuild({ topicsDesk:false, studio:{
    title:'阅读编辑室', subtitle:'核实来源', entity:'品牌', focus:'阅读活动',
    topics:['夜读'], channels:['周刊'], ai:true, calendar:false, insights:true, accent:'#164545',
    formats:[
      { id:'article', label:'专栏', hint:'写正文', instruction:'整理手稿' },
      { id:'script', label:'脚本', hint:'写对白', instruction:'分镜' },
    ],
  } })
  const calls:ContentBrief[] = []
  const expected:ContentBrief[] = []
  const db = await isolated()
  const close = await serve(db.store, {
    ...fixture,
    async generate(_input, _signal, started) {
      await started()
      return build
    },
    async generateContent(brief) {
      calls.push(structuredClone(brief))
      return '改写结果' + calls.length
    },
  }, '127.0.0.1', 0, false)
  try {
    await page.goto('http://127.0.0.1:' + close.port)
    await compose(page).fill('创建阅读编辑室')
    await page.getByRole('button', { name:'开始构建' }).click()
    const app = page.frameLocator('iframe[title="应用预览"]')
    const click = (name:string) => app.getByRole('button', { name, exact:true }).click()
    const field = (name:string) => app.getByLabel(name, { exact:true })
    const question = '夜读在哪里集合？'
    const date = '2025-05-04'
    const other = { name:'青松', facts:'周五开放', source:'月报', note:'东馆集合' }
    const current = { name:'白桦', facts:'周六开放', source:'周报', note:'西馆集合' }
    async function record(source:string, note:string) {
      await app.getByLabel(/^用户问题/).fill(question)
      await app.getByLabel(/^回答来源/).fill(source)
      await field('记录日期').fill(date)
      await app.getByLabel(/^是否提及/).selectOption('no')
      await app.getByLabel(/^引用备注/).fill(note)
      await click('保存记录')
    }
    async function prepare(brand:typeof current, body:string) {
      await app.locator('#start-brand').click()
      await app.locator('#brand-name').fill(brand.name)
      await app.getByLabel(/^事实材料/).fill(brand.facts)
      await app.locator('#brand-save').click()
      await expect(app.locator('#active-brand-name')).toHaveText(brand.name)
      await click('提及观察')
      await record(brand.source, brand.note)
      await record('未选简报', '测试联系地址 hidden@example.invalid')
      await app.getByRole('article').filter({ hasText:brand.source }).getByText('带入创作').click()
      await field('创作需求').fill('仅本地保留 private@example.invalid')
      await field('正文').fill(body)
    }
    async function generate(brand:typeof current, instruction:string, body?:string) {
      const options = app.getByRole('group', { name:'生成素材' })
      await expect(options.getByRole('checkbox', { checked:true })).toHaveCount(0)
      await field('本次生成引用品牌资料').check()
      await field('本次生成引用原始回答').check()
      if (body) await field('本次生成附带正文').check()
      await field('发送指令').fill(instruction)
      await click('核对发送内容')
      const input = [
        '内容形式：专栏',
        '品牌资料\n名称：' + brand.name + '\n已知资料：' + brand.facts,
        question + '\n回答来源：' + brand.source + '（' + date + '）\n手工记录：未提及\n引用备注（待核对）：' + brand.note,
        ...(body ? ['现有正文\n' + body] : []),
      ].join('\n\n')
      expect(await field('待发送原文').textContent()).toBe(input)
      await click('申请生成候选稿')
      const dialog = page.getByRole('dialog')
      await expect(dialog).toBeVisible()
      expect(await dialog.locator('pre').allTextContents()).toEqual([instruction, input])
      expect(calls).toStrictEqual(expected)
      await dialog.getByText('确认并发送').click()
      expected.push({ instruction, input })
      await expect(app.getByLabel(/^候选稿（可编辑）/)).toHaveValue('改写结果' + expected.length)
      expect(calls).toStrictEqual(expected)
      await expect(dialog).toBeHidden()
      const adopt = app.getByRole('button', { name:'采纳并替换正文', exact:true })
      // Chrome can expose the candidate before it composites the scrolled preview.
      await adopt.scrollIntoViewIfNeeded()
      await previewPainted(page)
      await adopt.click()
      await click('确定')
      await expect(field('正文')).toHaveValue('改写结果' + expected.length)
      await click('保存草稿')
    }

    await expect(app.locator('#start-brand')).toBeVisible({ timeout:12000 })
    await previewPainted(page)
    const local = '手写未发稿 draft@example.invalid'
    await prepare(other, local)
    await click('保存草稿')
    await click('概览')
    const original = '请到西馆。\n带上书签。'
    await prepare(current, original)
    await generate(current, '改写为两句，保留地点。', original)
    await click('概览')
    await click('切换品牌')
    await click('切换到' + other.name)
    await click('内容库')
    await click('查看详情与预览')
    await click('创建新稿')
    await expect(field('正文')).toHaveValue(local)
    await field('稿件标题').fill('夜读副本')
    await generate(other, '仅根据所选资料写邀请。')
    await expect(app.locator('main')).toContainText('改写结果2')
    await click('来源 · 专栏')
    await click('打开编辑')
    await expect(field('正文')).toHaveValue(local)
    await expect(app.getByText('参考回答 · ' + other.source)).toBeVisible()
    expect(calls).toStrictEqual(expected)
    expect(await app.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  } finally {
    await page.close()
    await close()
    await db.drop(true)
  }
})
