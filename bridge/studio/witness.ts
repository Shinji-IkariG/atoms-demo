import type { Scenario } from '../../shared/checks.ts'

export function studioScenario(): Scenario {
  const name = '示例客户松果'
  return {
    name: '新增客户，保存后在概览查看并重开核对',
    steps: [
      { action: 'click', selector: '#start-brand', value: '' },
      { action: 'fill', selector: '#brand-name', value: name },
      { action: 'click', selector: '#brand-save', value: '' },
      { action: 'contains', selector: '#active-brand-name', value: name },
    ],
    reopen: { input: '#brand-name', target: '.overview-brand-names' },
  }
}
