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
  // A draft can already show the sample before submission. With no click,
  // keep immediate autosave checks. Another tab may use a different selector.
  const click = rule.steps.findIndex((s,i) => i > entry && s.action === 'click')
  const start = click < 0 ? entry : click
  let check = -1
  for (let i = start + 1; i < rule.steps.length; i++) {
    const step = rule.steps[i]!
    if (step.action !== 'contains' || step.value !== sample || step.selector === input) continue
    if (step.selector === target) return { entry, check:i, target }
    if (check < 0) check = i
  }
  if (check < 0) return null
  return { entry, check, target }
}

// Test only through the saved-record assertion. Later actions may hide or delete the record.
export function trialSteps(rule: Scenario, marker: string) {
  const plan = reopenPlan(rule)
  if (!plan) return null
  const field = rule.steps[plan.entry]!
  return rule.steps.slice(0, plan.check + 1).map((step,i) => {
    const checksSample = i > plan.entry && step.value === field.value &&
      (step.action === 'contains' || (step.action === 'value' && step.selector === field.selector))
    return i === plan.entry || checksSample ? { ...step, value:marker } : step
  })
}
