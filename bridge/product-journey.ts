export function productJourneyGuide(): string {
  return `Scenario (shared/checks.ts): 2-8 offline steps from empty data. Never trigger AI generation or external sends. Use null if untestable.
For repeat entry, save one record, reopen New, reuse prior values if available, save a distinct second record, then assert both visible via contains, preferably in the same list. Leave over-budget two-record flows to manual acceptance.
For linked work save a fictional item. Have the same user edit or advance that record in a downstream view. Verify the change (scheduled title in chosen day's row). For a single task check its outcome. End with an assertion that would fail before the change. Tab clicks, headings, toasts and input echoes prove nothing.
Use unique stable CSS selectors. On revision recheck the same path and selectors. For reopen, set input to a free-text fill selector used once. Assert contains on the saved row with exactly the filled text before edits. The probe inserts a marker and stops there. Set target to the marker element on fresh load without navigation. Otherwise set both to "".`
}
