import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { transformWithOxc } from 'vite'
import type { Blueprint } from '../shared/intent.ts'

const component = new URL('../web/src/ProductMap.tsx', import.meta.url)
const css = new URL('../web/src/product-map.css', import.meta.url)
const { code } = await transformWithOxc(readFileSync(component, 'utf8'), component.pathname)
const hooks = registerHooks({
  load(url, context, next) {
    if (url === component.href || url === css.href) {
      return { shortCircuit:true, format:'module', source:url === css.href ? '' : code }
    }
    return next(url, context)
  },
})
const { ProductMap } = await import('../web/src/ProductMap.tsx').finally(() => hooks.deregister())
const render = (blueprint: Blueprint) => renderToStaticMarkup(createElement(ProductMap, { blueprint }))

const plan: Blueprint = {
  goal:'不重复目标', storage:'不重复保存说明', limits:[], questions:[],
  steps:['选择客户', '排期脚本'], checks:['日历出现待办', '另一客户的待办不变'],
}

test('旧方案不补造分区', () => assert.equal(render(plan), ''))

test('按原文呈现职责、流转和可展开的验收路径', () => {
  const html = render({ ...plan, architecture:{
    audience:'内容团队', modules:['客户：区分项目', '稿件与脚本', '日历', '待办'],
    flow:'<稿件> 排期后同步到日历', ai:null, recovery:'保留草稿',
  } })
  assert.match(html, /原方案参考.*客户：.*区分项目.*稿件与脚本.*日历.*待办.*&lt;稿件&gt;.*同步到日历/)
  assert.match(html, /<details><summary>亲手验收.*选择客户.*排期脚本.*日历出现待办.*另一客户的待办不变/)
  assert.doesNotMatch(html, /不重复|<稿件>/)
})

for (const [area, step, check] of [
  ['候补登记', '登记一次', '名单增加一人'],
  ['库存管理', '记录出库', '库存减少'],
  ['个人计时', '暂停计时', '读数停止变化'],
] as const) {
  test(area + '保留单一分区', () => {
    const html = render({ ...plan, steps:[step], checks:[check], architecture:{
      audience:'使用者', modules:[area], flow:step + '后' + check, ai:null, recovery:'重试',
    } })
    assert.match(html, /分区与职责（1）/)
    assert.ok(html.includes(area) && html.includes(step) && html.includes(check))
    assert.doesNotMatch(html, /客户|脚本/)
  })
}
