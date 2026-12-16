export function productImplementationGuide(): string {
  return `Map each approved requirement to a clickable entry, action, visible result and reopen/edit path. Keep a single task focused.
Link workflows via distinct views with shared state. Keep selection, isolate records and sync lists, details, counts and charts.
Give each deliverable type editable fields, validation and a result. From an existing record run the next approved action independently with editable source values and link results back.
If approval is required, bind it to ID and reviewed revision. Require valid approval in both saved and staged states for gated actions. Core field or link edits invalidate approval until separate reapproval. Unrelated notes do not. Keep prior revisions and decisions viewable.
Wire all controls. No dead navigation, fake charts, invented data or simulated success. Preserve sharing and permissions. Use only approved features with required consent. On failure or cancellation keep work editable, explain retry.
For approved AI purposes only, check window.appAI?.available on render. If false or absent, put core manual fields first, disable AI actions and replace AI instructions with one short unavailable hint. Never fake answers. When available, show the exact instruction and input beside one clear AI action. Require host confirmation each time. No in-app confirmation or auto-submit. Never overwrite work before explicit acceptance.
Manual acceptance: create two records with test data, edit one, finish any linked step, reopen. Check actual values across views and verify the other record stayed unchanged. Automate only 2-8 offline steps without AI.`;
}
