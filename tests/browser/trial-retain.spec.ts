import { compose, expect, previewPainted, test } from './session.ts'

test.use({ colorScheme:'dark' })

for (const save of [false,true]) {
  test(save?'体验记录可改存为单个项目':'未编辑直接填入，输入后可取消或确认放弃',async({page,isMobile})=>{
    if (isMobile && !save) await page.setViewportSize({width:320,height:568})
    const writes:string[]=[]
    page.on('request',r=>{if (r.method()==='POST') writes.push(new URL(r.url()).pathname)})
    const button=(name:string)=>page.getByRole('button',{name,exact:true})
    const app=page.frameLocator('iframe[title=体验应用]')
    const device=app.locator('#device')
    const decision=page.getByRole('alertdialog')
    await page.goto('/')
    await button('体验社区维修站').click()
    await expect(button('保存为项目')).toBeEnabled()
    await previewPainted(page)
    if (!save) {
      await button('需求与方案').click()
      const prompt=await page.locator('.trial-design blockquote').innerText()
      await button('填入首页').click()
      await expect(compose(page)).toHaveValue(prompt)
      await compose(page).fill('草稿')
      await button('体验社区维修站').click()
      await expect(button('保存为项目')).toBeEnabled()
      await previewPainted(page)
    }
    await device.fill('阅读灯')
    if (save) {
      await app.locator('#fault').fill('灯罩松动')
      await app.getByRole('button',{name:'保存工单',exact:true}).click()
      await expect(app.locator('body')).toContainText('WX-0005')
    }
    const confirm=async()=>{
      await button('需求与方案').click()
      await button(save?'填入首页':'追加到首页草稿').click()
      await expect(decision).toContainText('丢弃本次体验的记录和输入')
      await expect(button('继续体验')).toBeFocused()
      expect(await decision.evaluate(el=>el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight)).toBe(true)
      expect(writes).toEqual([])
    }
    await confirm()
    if (save) {
      await decision.getByRole('button',{name:'保存为项目'}).click()
      await expect(decision).toContainText('未提交的输入不会带入')
      await button('创建并打开').dblclick()
      await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
      expect(writes).toEqual(['/api/projects/from-example'])
      const {projects}=await (await page.request.get('/api/projects')).json()
      expect(projects).toHaveLength(1)
      const state=await (await page.request.get('/api/projects/'+projects[0].id+'/workspace')).json()
      expect(JSON.stringify(state.data.values)).toContain('阅读灯')
    } else {
      await button('继续体验').click()
      await expect(device).toHaveValue('阅读灯')
      await confirm()
      await page.keyboard.press('Escape')
      await expect(device).toHaveValue('阅读灯')
      await confirm()
      await button('放弃并填入首页').click()
      await expect(compose(page)).toHaveValue(/^草稿\n.+/)
      expect(writes).toEqual([])
    }
  })
}
