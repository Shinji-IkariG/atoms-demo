import type { Scenario } from '../../shared/checks.ts'

export function studioScenario(): Scenario {
  const name = '示例客户松果'
  return {
    name: '创建客户并在创作中心保存草稿，到内容库核对标题。重开核对当前客户',
    steps: [
      { action: 'click', selector: '#start-brand', value: '' },
      { action: 'fill', selector: '#brand-name', value: name },
      { action: 'click', selector: '#brand-save', value: '' },
      { action: 'contains', selector: '#active-brand-name', value: name },
      { action: 'click', selector: 'header [data-page="compose"]', value: '' },
      { action: 'fill', selector: '#document-title', value: '雨天出行要带什么' },
      { action: 'click', selector: '#save-draft', value: '' },
      { action: 'contains', selector: '#library-title', value: '雨天出行要带什么' },
    ],
    reopen: { input: '#brand-name', target: '#active-brand-name' },
  }
}
