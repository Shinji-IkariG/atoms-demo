export function productImplementationGuide(): string {
  return `Privately map each approved requirement to a clickable entry, action, visible outcome and path to reopen or revise it. Keep a single task focused. Follow the approved workflow, never a keyword.
Give related workflows distinct reachable views with their own controls and shared state. Link records by stable IDs. Preserve selection, isolate unrelated records and reflect edits across lists, details, counts and charts from the same data.
Give each deliverable type its own editable fields, validation and usable result. From an existing record launch the next approved action directly, carry values forward, allow edits and completion independently, and link back to the source.
Wire every control. No dead navigation, fake charts, invented user data or simulated success. Preserve sharing and permissions. Use only approved capabilities with required consent. On failure or cancellation keep work editable and explain retry.
For approved AI, check window.appAI?.available on render. If false or absent, put core manual fields first, disable AI actions and replace AI instructions with one short unavailable hint. Never fake answers. When available, show the exact instruction and input for host confirmation each time.
Manual acceptance: create two records with fictional data, edit one, complete a linked step if applicable, return and reopen. Verify actual values across views and that the other record stayed unchanged. Automated scenarios cover only 2-8 offline steps without AI.`;
}
