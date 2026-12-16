export function productImplementationGuide(): string {
  return `Map each approved requirement to a clickable entry, action, visible result and way to reopen or revise it. Keep a single task focused.
Give related workflows distinct reachable views with shared state. Preserve selection, isolate unrelated records and sync lists, details, counts and charts.
Give each deliverable type editable fields, validation and a usable result. From an existing record launch the next approved action with editable source values, complete that step independently and link the outcome back to its source.
If approval is required, bind it to ID and reviewed revision. Require valid approval in both saved and staged states for gated actions. Core field or link edits invalidate approval until separate reapproval. Unrelated notes do not. Keep prior revisions and decisions viewable.
Wire every control. No dead navigation, fake charts, invented data or simulated success. Preserve sharing and permissions. Use approved features with required consent. On failure or cancellation keep work editable and explain retry.
For approved AI, check window.appAI?.available on render. If false or absent, put core manual fields first, disable AI actions and replace AI instructions with one short unavailable hint. Never fake answers. When available, show the exact instruction and input for host confirmation each time.
Manual acceptance: create two records with fictional data, edit one, complete a linked step if applicable, return and reopen. Verify actual values across views and that the other record stayed unchanged. Automated scenarios cover only 2-8 offline steps without AI.`;
}
