import type { Locator, Page } from '@playwright/test'
import { expect, test } from './session.ts'

const id = 'cb185a01-4582-4ceb-ab33-b20fc0888157'
const project = {
  id, title:'品牌内容工作台', prompt:'做一个品牌内容工作台。按品牌管理参考资料、创作图文和视频脚本，再把保存的内容排入营销日历。',
  revision:3, activeId:null, createdAt:1, updatedAt:2,
}
const blueprint = {
  goal:'帮助运营人员按品牌管理内容，从品牌素材生成多种稿件，并制定关联稿件的营销计划。',
  steps:['选择品牌','录入素材','撰写稿件','核实来源','安排发布时间','标记已发布'],
  checks:['内容按品牌隔离','保存可重开','切换稿件','日历关联稿件','可修改排期'],
  storage:'仅保存在当前项目', limits:['无法联网检索和监测搜索排名。','无法生成真实视频文件。','不自动发布。'],
  architecture:{ audience:'运营人员', modules:[
    '品牌与素材库：按品牌维护产品信息、目标受众、核心问题和原文依据。',
    '文章工作台：围绕目标问题撰写有论点、段落和依据的文章，逐段修改与核实。',
    '图文工作台：生成标题、分段文案和配图说明，排版预览待确认。',
    '视频脚本工作台：逐镜编辑画面描述、口播和时长，独立保存脚本。',
    '视频交付：基于脚本制作定时文字分镜预览。',
    '营销日历：制定营销主题、关联稿件和安排时间。',
  ], flow:'选择品牌和原文素材，指定目标问题与内容体裁。核实并保存稿件后，可将稿件排入营销日历。',
  recovery:'保留原稿', ai:{ input:'已选素材', purpose:'起草内容', output:'稿件' } },
  questions:[
    { question:'脚本如何交付给同事？', choices:['按时长播放文字分镜','导出可编辑的脚本'] },
    { question:'到达计划时间后，如何确认发布？', choices:['手动标记已发布','保留为待办，随时调整排期'] },
  ],
}
const template = { id:'df313860-9843-4091-be0b-c3ba7db7cc47', projectId:id, kind:'plan', status:'complete',
  instruction:project.prompt, notes:'初步方案', baseId:null, createdAt:Date.now(), events:[], blueprint }

async function openReview(page: Page, waiting = false, subject = template) {
  const job = { ...subject }
  const requests: { kind:string, instruction:string, plan?:string }[] = []
  let finished = !waiting
  const ready = Promise.withResolvers<void>()
  const current = () => finished ? job : { ...job, status:'running', blueprint:null,
    createdAt:Date.now()-72000, instruction:project.prompt.repeat(10),
    events:[{ stage:'generating', phase:'design', at:Date.now() }] }
  await page.route('**/workspace', route => route.fulfill({ json:{
    project, jobs:[current()], active:null, versions:[], data:{ revision:0, values:{} },
  } }))
  await page.route('**/projects/*/jobs/*', route => route.fulfill({ json:current() }))
  await page.route('**/events', async route => {
    await ready.promise
    finished = true
    return route.fulfill({ contentType:'text/event-stream', body:'data: ' + JSON.stringify(job) + '\n\n' })
  })
  await page.route('**/projects/*/jobs', route => {
    const request = route.request().postDataJSON()
    requests.push(request)
    Object.assign(job, { id:request.id, instruction:request.instruction })
    return route.fulfill({ json:job })
  })
  await page.goto('/projects/' + id)
  const dialog = page.getByRole('dialog', { name:'确认初步方案' })
  await expect(dialog.locator('h2')).toBeFocused()
  return { dialog, requests, complete:ready.resolve, approve:dialog.getByRole('button', { name:'批准并构建' }) }
}

async function fits(dialog: Locator) {
  await expect(dialog.locator('footer')).toBeInViewport({ ratio:1 })
  const overflow = await dialog.evaluate(el =>
    [el,...el.querySelectorAll('.review-scroll,footer,fieldset,fieldset button')].some(item => item.scrollWidth > item.clientWidth + 1))
  expect(overflow).toBe(false)
}

test('方案首屏可读，展开职责后能直达未答题，反馈不会替用户批准', async ({ page, isMobile }) => {
  await page.setViewportSize(isMobile ? { width:320, height:640 } : { width:1280, height:800 })
  const { dialog, requests, approve } = await openReview(page)
  const button = (name:string) => dialog.getByRole('button', { name, exact:true })
  const activate = (item:Locator) => isMobile ? item.tap() : item.press('Enter')
  await expect(dialog.getByText(blueprint.goal, { exact:true })).toBeInViewport()
  await expect(dialog.getByText('脚本如何交付给同事？', { exact:true })).toBeInViewport()
  await expect(dialog.locator('[aria-pressed=true]')).toHaveCount(0)
  await expect(approve).toBeDisabled()
  await fits(dialog)
  if (isMobile) await activate(dialog.getByText(/分区与职责/))
  await expect(dialog.getByRole('listitem').filter({ hasText:'逐镜编辑画面描述' })).toBeVisible()
  await activate(button('待答 2 题'))
  await expect(dialog.getByRole('group', { name:'脚本如何交付给同事？' })).toBeFocused()
  await activate(button('按时长播放文字分镜'))
  await expect(approve).toBeDisabled()
  await activate(button('待答 1 题'))
  await expect(dialog.getByRole('group', { name:/到达计划时间/ })).toBeFocused()
  await expect(button('手动标记已发布')).toBeInViewport({ ratio:1 })
  await activate(button('手动标记已发布'))
  await expect(approve).toBeEnabled()
  await activate(button('手动标记已发布'))
  await expect(approve).toBeDisabled()
  await expect(button('手动标记已发布')).toHaveAttribute('aria-pressed','false')
  await activate(button('手动标记已发布'))
  const custom = dialog.getByLabel('自定义回答 2')
  await custom.focus()
  await expect(custom).toHaveValue('')
  await custom.fill('标记后可以撤销')
  await expect(button('手动标记已发布')).toHaveAttribute('aria-pressed','false')
  await dialog.getByLabel('方案反馈').fill('保留原有素材')
  await fits(dialog)
  expect(requests).toHaveLength(0)
  await activate(button('按反馈重拟'))
  await expect(dialog.getByRole('heading', { name:'确认调整后的方案' })).toBeVisible()
  await activate(dialog.getByText('查看本轮修改意见'))
  await expect(dialog.getByText('保留原有素材', { exact:true })).toBeVisible()
  await expect(approve).toBeDisabled()
  await expect(dialog.locator('[aria-pressed=true]')).toHaveCount(0)
  expect(requests).toMatchObject([{ kind:'plan', instruction:expect.stringContaining('标记后可以撤销') }])
  expect(requests[0]!.instruction).not.toContain('手动标记已发布')
})

test('等待时返回对话，方案到达不抢焦点，草稿须主动加入', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:390, height:844 })
  const { dialog, requests, complete } = await openReview(page,true)
  await expect(dialog.getByRole('status')).toHaveText('正在复核业务流程')
  await expect(dialog.getByRole('timer')).toHaveText(/已用 1 分 \d+ 秒/)
  await dialog.getByRole('button', { name:'展开全部需求' }).click()
  await expect(dialog.getByRole('button', { name:'收起需求' })).toHaveAttribute('aria-expanded','true')
  await fits(dialog)
  await dialog.getByRole('button', { name:'先看对话' }).click()
  const input = page.getByLabel('继续描述需求')
  await input.fill('补充限制，请保留原稿')
  complete()
  const reopen = page.getByRole('button', { name:'查看初步方案' })
  await expect(reopen).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(input).toBeFocused()
  await reopen.click()
  await expect(dialog.getByLabel('方案反馈')).toHaveValue('')
  await dialog.getByText(/对话里还有草稿/).click()
  await dialog.getByRole('button', { name:'复制到反馈' }).click()
  await expect(dialog.getByLabel('方案反馈')).toHaveValue('补充限制，请保留原稿')
  expect(requests).toHaveLength(0)
})

test('等待完成时回到方案顶部，修改全文时保持焦点和待提交正文', async ({ page, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width:320, height:640 })
  const { dialog, requests, complete } = await openReview(page,true)
  await dialog.getByRole('button', { name:'展开全部需求' }).click()
  await dialog.getByRole('button', { name:'收起需求' }).scrollIntoViewIfNeeded()
  complete()
  await expect(dialog.getByRole('region', { name:'方案进度' })).toHaveCount(0)
  await expect(dialog.getByText(blueprint.goal, { exact:true })).toBeInViewport()
  await expect(dialog.locator('h2')).toBeFocused()
  await dialog.getByText('查看或修改方案全文').click()
  const editor = dialog.getByLabel('方案正文')
  const prose = '改成手动录入' + 'x'.repeat(200)
  await editor.fill(prose)
  await expect(editor).toBeFocused()
  await expect(editor).toBeInViewport({ ratio:1 })
  await dialog.getByText('收起全文').click()
  await expect(dialog.locator('.review-description').getByText(prose, { exact:true })).toBeVisible()
  await dialog.getByRole('button', { name:'按反馈重拟' }).click()
  await expect.poll(() => requests).toMatchObject([{ kind:'plan', instruction:expect.stringContaining(prose) }])
  expect(requests[0]!.instruction).not.toContain(blueprint.goal)
})

test('待答题和三个选项都达到长度上限时，从题头开始阅读', async ({ page, isMobile }) => {
  await page.setViewportSize(isMobile ? { width:320, height:568 } : { width:1280, height:720 })
  const question = '如何选' + '项'.repeat(117)
  const choices = ['甲','乙','丙'].map(label => label + '核'.repeat(95))
  const { dialog, approve } = await openReview(page,false,{
    ...template, blueprint:{ ...blueprint, questions:[{ question, choices }] },
  })
  await dialog.getByRole('button', { name:'待答 1 题' }).click()
  await expect(dialog.getByRole('group', { name:question })).toBeFocused()
  await expect(dialog.locator('legend')).toBeInViewport({ ratio:1 })
  await expect(approve).toBeDisabled()
  await fits(dialog)
})
