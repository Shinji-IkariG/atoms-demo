import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { transformWithOxc } from 'vite'
const component = new URL('../web/src/IdeaStarters.tsx', import.meta.url)
const css = new URL('../web/src/idea-starters.css', import.meta.url)
const { code } = await transformWithOxc(readFileSync(component, 'utf8'), component.pathname)
const hooks = registerHooks({
  load(url, context, next) {
    if (url === component.href || url === css.href) {
      return { shortCircuit:true, format:'module', source:url === css.href ? '' : code }
    }
    return next(url, context)
  },
})
const { IdeaStarters } = await import('../web/src/IdeaStarters.tsx').finally(() => hooks.deregister())

test('每次选择只预填对应需求，按钮不会提交表单', () => {
  const picked: string[] = []
  const { children } = IdeaStarters({ onPick: prompt => picked.push(prompt), disabled: false }).props
  assert.deepEqual(picked, [])
  assert.equal(children.length, 3)
  for (const button of children) {
    assert.equal(button.type, 'button')
    assert.equal(button.props.type, 'button')
    assert.equal(button.props.disabled, false)
    button.props.onClick()
  }
  assert.equal(picked.length, 3)
  assert.deepEqual(children.map((el:{ props:{ children:string } }) => el.props.children), ['读书会报名', '器材借还', '接星星小游戏'])
  assert.match(picked[0]!, /读书会.*名额.*候补.*取消.*最早.*转正.*签到.*到场人数/)
  assert.match(picked[1]!, /器材.*数量.*超量.*分批归还.*送修.*修复.*可借库存.*刷新/)
  assert.match(picked[2]!, /小游戏.*加一分.*结束.*再玩/)
})

test('禁用时所有示例按钮均不可选', () => {
  const { children } = IdeaStarters({ onPick: () => assert.fail(), disabled: true }).props
  assert.equal(children.length, 3)
  for (const button of children) assert.equal(button.props.disabled, true)
})
