export function dataDesignGuide(): string {
  return `Only requested links. Keep single tasks simple. Real project data is not injected. Never seed invented records or imply external actions.
Use a stable unique ID per entity. Link views and records by ID only. One source per fact. Let users reopen items for next step without retyping. Give independent tasks a status and due date if relevant. Local YYYY-MM-DD.
Exclude archived items from active lists and active totals. Retain historical totals. Block deletion of referenced items or resolve links atomically.
On open and before each explicit commit read window.appStore.get(key, fallback). Preserve keys and unknown fields on state and records. Stage linked edits by ID on a full copy. Validate references.
If approval is required, bind it to ID and reviewed revision. Require valid approval in both saved and staged states for gated actions. Core field or link edits invalidate approval until separate reapproval. Unrelated notes do not. Keep prior revisions and decisions viewable.
Reuse the key in window.appStore.set(key, next) in try/catch. Only on true adopt next and refresh views. On render derive counts, reports and totals from committed records. Preview calculations from draft inputs without saving. On false or throw show error and keep edits and prior data for retry.
Send only user-selected input on request when window.appAI.available. Keep output editable and separate until reviewed and explicitly saved. Allow manual editing.`
}
