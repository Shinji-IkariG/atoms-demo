export function workspaceUxGuide(): string {
  return `Fit colors and navigation to confirmed tasks, never templates. Keep a single task focused on one screen. Avoid bloated dashboards.
Give each workflow a named workspace. Start follow-up work independently or reuse linked details.
Show scope, record and status by the primary action. Show location on desktop and mobile. Use labeled touch navigation, one pane and visible back. Reflow at 360px without clipping.
Use search or filters. Distinguish results by parent or date. Back restores scope, filters, selection and scroll. Protect unsaved edits.
When empty offer a direct action to create the first record. For no matches offer to clear filters. Never invent records, metrics or capabilities. Preserve permissions and sharing scope.
Prefer inline forms or expandable details over showModal(). Avoid autofocus and scripted focus.
Wire every control to a visible result or omit it. Link views by stable IDs. Derive counts and pending work from shared records. Refresh all affected views. Allow undo for destructive changes. On failure keep input and show what went wrong and how to retry.
For dynamic choices create a fresh option node for each select and datalist.
Manual acceptance. Create a record, edit it in another workspace, return, then add a second using saved details. Verify status or count changes, unrelated records intact and chosen date. Automate only 2-8 offline steps without AI.`
}
