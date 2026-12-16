import { compose, expect, test } from './session.ts'

for (const kind of ['plan', 'build']) {
  test('长时间等待、重连和停止不重复提交 ' + kind, async ({ page, isMobile }) => {
    const plan = kind === 'plan'
    if (isMobile) await page.setViewportSize({ width:320, height:780 })
    await page.clock.install()
    await page.addInitScript(() => {
      class Stream extends EventTarget {
        static OPEN = 1
        readyState = 1
        onmessage?: (event: MessageEvent) => void
        onerror?: () => void
        constructor() {
          super()
          window.addEventListener('snapshot', e => {
            if (this.readyState === 1) this.onmessage?.(e as MessageEvent)
          })
          window.addEventListener('disconnect', () => {
            if (this.readyState === 1) this.onerror?.()
          })
        }
        close() { this.readyState = 2 }
      }
      Object.defineProperty(window, 'EventSource', { value:Stream })
    })
    const starts: string[] = []
    const stops: string[] = []
    const job = {
      id:'', kind, instruction:'整理清单', baseId:null, selection:null, status:'running',
      createdAt:0, events:[{ stage:'generating', at:0, phase:undefined as string | undefined }],
      plan:null, notes:'', blueprint:null,
    }
    await page.route('**/api/projects/*/jobs', async route => {
      const input = route.request().postDataJSON()
      starts.push(input.kind)
      job.id = input.id
      job.createdAt = job.events[0]!.at = await page.evaluate(() => Date.now())
      await route.fulfill({ json:job })
    })
    await page.route('**/api/projects/*/workspace', async route => {
      const response = await route.fetch()
      await route.fulfill({ response, json:{ ...await response.json(), jobs:[job] } })
    })
    await page.route('**/api/projects/*/jobs/*', route => route.fulfill({ json:job }))
    await page.route('**/api/projects/*/jobs/*/stop', async route => {
      stops.push(route.request().url().split('/').at(-2)!)
      job.status = 'stopped'
      job.notes = '已停止'
      await route.fulfill({ json:job })
    })
    await page.goto('/')
    await compose(page).fill(job.instruction)
    if (plan) await page.getByText('帮我理清需求').click()
    await page.getByLabel(plan ? '生成计划' : '开始构建').click()
    const card = page.locator('.work-progress')
    const status = card.getByRole('status')
    const initial = plan ? '正在整理计划' : '正在处理构建需求'
    await expect(status).toHaveText(initial)
    await page.clock.fastForward(300000)
    await expect(card.getByRole('timer')).toContainText('已用 5 分')
    await expect(status).toHaveText(initial)
    await expect(card).toContainText(plan ? '批准后才会构建应用' : '生成可试用的应用')
    await expect(card).toContainText('无需重复提交')
    await expect(card).toContainText('请点「停止」')
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    const emit = () => page.evaluate(data => window.dispatchEvent(new MessageEvent('snapshot', { data })), JSON.stringify(job))
    job.events.push({ stage:'generating', phase:plan ? 'design' : 'compose', at:job.createdAt + 300000 })
    await emit()
    const phase = plan ? '正在设计业务流程' : '正在实现应用'
    await expect(status).toHaveText(phase)
    await page.evaluate(() => window.dispatchEvent(new Event('disconnect')))
    await expect(status).toBeVisible()
    await expect(status).toHaveText('正在重新连接，上次状态为' + phase)
    await emit()
    await expect(status).toHaveText(phase)
    await page.reload()
    await expect(status).toHaveText(phase)
    await page.getByRole('button', { name:'停止', exact:true }).click()
    await expect(card).toHaveCount(0)
    await page.reload()
    await expect(page.locator('.job-stop')).toContainText('已停止')
    expect(starts).toEqual([kind])
    expect(stops).toEqual([job.id])
  })
}
