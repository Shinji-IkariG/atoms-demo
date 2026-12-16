import { compose, expect, test } from './session.ts'

for (const [name, script, reopen] of [
  ['持续显示样本', 'if(output.textContent)output.title="saved"', 'ok'],
  ['回显 900ms 后清键', 'if(output.textContent)setTimeout(()=>appStore.set("answer",""),900)', 'not-retained'],
  ['回显后被浮层遮挡', `if(output.textContent)setTimeout(()=>{
    const cover=document.createElement("div")
    cover.style.cssText="position:fixed;inset:0;background:white;z-index:10"
    document.body.append(cover)
  },850)`, 'not-visible'],
  ['中途隐藏后重新显示时间不足', `if(output.textContent){
    setTimeout(()=>output.hidden=true,800)
    setTimeout(()=>output.hidden=false,1100)
  }`, 'not-visible'],
  // Two post-click steps take 180ms before the 18 write samples begin.
  ['临近截止才写入样本', `document.querySelector("form").onsubmit=e=>{
    e.preventDefault()
    output.textContent=document.querySelector("input").value
    setTimeout(()=>appStore.set("answer",output.textContent),1420)
  }`, 'not-written'],
] as const) {
  test(name, async ({ page }, info) => {
    const button = (name:string) => page.getByRole('button', { name, exact:true })
    await page.goto('/')
    await compose(page).fill('重开保存')
    const first = page.waitForResponse('**/versions/*/verification')
    await button('开始构建').click()
    await first
    if (await page.locator('.mobile-modes').isVisible()) await button('工作区').click()
    await button('代码').click()
    await button('main.js').click()
    await page.getByLabel('源代码').press('Control+End')
    await page.keyboard.insertText(';' + script)
    const saved = page.waitForResponse('**/versions/*/verification')
    const start = performance.now()
    await button('保存版本').click()
    const report = await (await saved).json()
    if (reopen === 'ok') console.log(info.project.name, 'save to report (ms)', Math.round(performance.now() - start))
    expect(report).toMatchObject({ reopen, desktop:{ result:'ok' }, mobile:{ result:'ok' } })
  })
}
