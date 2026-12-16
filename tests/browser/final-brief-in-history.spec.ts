import { expect, test } from './session.ts'

const id = '11111111-1111-4111-8111-111111111111'
const project = { id, title:'清单', prompt:'创建清单', revision:2, activeId:'b', activeNumber:2, createdAt:1, updatedAt:3 }
const versions = ['b','a'].map((id,i) => ({
  id, number:2-i, notes:'版本说明', createdAt:2-i, verification:null,
  files:{ html:'<main>清单</main>', js:'', css:'' }, scenario:null, previousScenario:null,
}))
const jobs = ['a','b'].map((id,i) => ({
  id, kind:'build', status:'complete', baseId:i ? 'a' : null, instruction:i ? '增加排序' : '创建清单',
  notes:'版本说明', events:[], createdAt:i+1, plan:i ? '按日期降序' : '只显示未完成项\n' + 'abc'.repeat(500) + '\n支持归档',
}))

for (const approved of [true,false]) {
  test(approved ? '对比可展开并选中各版完整批准方案' : '直接生成和缺失任务的旧版均不借用其他方案', async ({page}) => {
    const records = approved ? jobs : [{ ...jobs[0], id:'other' }, { ...jobs[1], plan:null }]
    await page.route('**/workspace', route => route.fulfill({ json:{
      project, jobs:records, versions, active:versions[0], data:{ revision:0, values:{} },
    }}))
    await page.route('**/versions/a', route => route.fulfill({ json:versions[1] }))
    await page.route('**/versions/*/verification', route => route.fulfill({ json:{ ...route.request().postDataJSON(), at:Date.now() } }))
    await page.goto('/projects/' + id)
    await page.getByLabel('版本历史', { exact:true }).click()
    await page.getByRole('button', { name:'与当前版对比' }).click()
    const panel = page.getByRole('region', { name:'版本对比' })
    await expect(panel).toContainText('原始意图 · 增加排序')
    if (!approved) {
      await expect(panel).toContainText('暂无任务记录')
      await expect(panel.getByText('已批准方案')).toHaveCount(0)
      return
    }
    for (const job of jobs) {
      const label = job.id === project.activeId ? '当前 v2' : '所选 v1'
      const row = panel.locator('div').filter({ has:page.getByText(label, { exact:true }) })
      await expect(row).toContainText('原始意图 · ' + job.instruction)
      const body = row.locator('details p')
      await expect(body).toBeHidden()
      await row.getByText('已批准方案').click()
      await body.selectText()
      expect(await page.evaluate(() => getSelection()?.toString())).toBe(job.plan)
    }
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await panel.getByText(/数据沿用 · v1/).scrollIntoViewIfNeeded()
  })
}
