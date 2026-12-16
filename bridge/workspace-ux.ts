export function workspaceUxGuide(): string {
  return `Fit colors and navigation to confirmed tasks and record links, never keywords or templates. Keep a single task focused on one screen. Avoid bloated dashboards and card stacks.
Give each workflow a named, directly reachable workspace with actions. Start follow-up work independently or from linked records without retyping.
Show scope, record identity and status by the primary action. On desktop and mobile show location and destinations. Use labeled touch navigation, one pane and visible back. Reflow at 360px without clipping.
Use search or filters. Distinguish results by parent or date. Back restores scope, filters, selection and scroll. Protect unsaved edits.
When empty explain the first step and offer a direct action to create the first record. For no matches offer to clear filters. Never invent records, metrics or capabilities. Preserve permissions and sharing scope.
Prefer labeled inline forms and expandable details for automated workflows. Synthetic clicks lack user activation, so showModal() can trigger a blocked focus attempt. Keep these paths usable without autofocus or scripted focus.
Wire every control to a visible result or omit it. Link views by stable IDs. Derive counts and pending work from shared records. Refresh all affected views. Allow undo for destructive changes. On failure keep input and show what went wrong and how to retry.
Manual acceptance. Create a record, find it in another workspace, act on it, return and verify the status or count change and unrelated records intact. Check dated items under the chosen date. Automate only 2-8 offline steps without AI.`
}
