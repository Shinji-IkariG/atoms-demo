import type { Scenario } from './checks.ts'

// Only test a named free-text field with a corresponding visible assertion.
// Missing instructions and old versions still get ordinary interaction checks.
export function reopenPlan(rule: Scenario | null | undefined) {
  if (!rule?.reopen?.input || !rule.reopen.target) return null
  const { input, target } = rule.reopen
  const fields = rule.steps.filter(s => s.action === 'fill' && s.selector === input)
  const sample = fields[0]?.value
  if (fields.length !== 1 || !sample?.trim()) return null
  const entry = rule.steps.indexOf(fields[0]!)
  const check = rule.steps.findIndex((s,i) => i > entry && s.action === 'contains' && s.value === sample)
  if (check < 0) return null
  return { entry, check, target }
}

// Test only through the saved-record assertion. Later actions may hide or delete the record.
export function trialSteps(rule: Scenario, marker: string) {
  const plan = reopenPlan(rule)
  if (!plan) return null
  return rule.steps.slice(0, plan.check + 1).map((step,i) => {
    const checksInput = i > plan.entry && step.action === 'value' &&
      step.selector === rule.steps[plan.entry]?.selector && step.value === rule.steps[plan.entry]?.value
    return i === plan.entry || i === plan.check || checksInput ? { ...step, value:marker } : step
  })
}
