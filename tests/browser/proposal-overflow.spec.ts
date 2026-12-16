import type { Locator } from '@playwright/test'
import { expect, test } from './session.ts'

const id = '674b8d72-0a33-45c4-b136-3fc9a71885ab'
const project = { id, title:'读书记录', prompt:'整理读书记录', revision:1, activeId:null, createdAt:1, updatedAt:2 }
const blueprint = {
  goal:'按书目整理阅读笔记，方便回顾。',
  steps:Array.from({ length:6 }, (_,i) => '第' + (i+1) + '章，' + '整理摘录并记录阅读心得。'.repeat(6)),
  checks:['可以重新打开'], storage:'本地保存', limits:[],
  questions:[
    { question:'按什么排序？', choices:['按日期','按书名'] },
    { question:'如何展示？', choices:['列表','卡片'] },
  ],
}

for (const [width,height] of [[320,568],[568,320],[390,700],[1280,800]] as const) {
  test(`长方案修改、稍后返回与批准 ${width}×${height}`, async ({ page, isMobile }) => {
    test.skip(isMobile !== (width < 820))
    await page.setViewportSize({ width,height })
    const job = { id:'dc04b612-a7f5-41bc-bb21-e98e0717fc92', projectId:id, kind:'plan', status:'complete',
      instruction:project.prompt, notes:'初步方案', baseId:null, createdAt:Date.now(), events:[], blueprint }
    const requests: { kind:string, plan:string }[] = []
    await page.route('**/workspace', route => route.fulfill({ json:{
      project, jobs:[job], active:null, versions:[], data:{ revision:0, values:{} },
    } }))
    await page.route('**/projects/*/jobs', route => {
      const request = route.request().postDataJSON()
      requests.push(request)
      return route.fulfill({ json:{ ...job, id:request.id } })
    })
    await page.goto('/projects/' + id)
    const dialog = page.getByRole('dialog', { name:'确认初步方案' })
    const button = (name:string) => dialog.getByRole('button', { name, exact:true })
    const activate = (item:Locator) => isMobile ? item.tap() : item.click()
    const approve = button('批准并构建')
    await expect(approve).toBeDisabled()
    await expect(approve).toBeInViewport({ ratio:1 })
    await activate(dialog.getByText('查看或修改方案全文'))
    const editor = dialog.getByLabel('方案正文')
    await expect(editor).toBeInViewport({ ratio:1 })
    await activate(editor)
    const edited = await editor.inputValue() + '\n增加章节索引'
    await editor.fill(edited)
    await expect(editor).toBeInViewport({ ratio:1 })
    await activate(button('待答 2 题'))
    await activate(button('按日期'))
    await expect(approve).toBeDisabled()
    await activate(button('待答 1 题'))
    const custom = dialog.getByLabel('自定义回答 2')
    await activate(custom)
    await custom.fill('按章节分组')
    const feedback = dialog.getByLabel('方案反馈')
    await activate(feedback)
    await feedback.fill('突出未读章节')
    await expect(button('按反馈重拟')).toBeInViewport({ ratio:1 })
    await activate(button('稍后'))
    await activate(page.getByRole('button', { name:'查看初步方案' }))
    await expect(editor).toHaveValue(edited)
    await expect(custom).toHaveValue('按章节分组')
    await expect(feedback).toHaveValue('突出未读章节')
    expect(requests).toHaveLength(0)
    await expect(approve).toBeInViewport({ ratio:1 })
    await activate(approve)
    await expect.poll(() => requests).toMatchObject([{ kind:'build', plan:expect.stringContaining(edited) }])
    for (const text of ['按日期','按章节分组','突出未读章节']) expect(requests[0]!.plan).toContain(text)
  })
}
