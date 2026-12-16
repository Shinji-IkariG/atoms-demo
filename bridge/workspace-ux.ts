export function workspaceUxGuide(): string {
  return `Design for confirmed tasks, not keywords. Keep a single task focused on one screen. Avoid bloated dashboards.
Give each workflow a named, reachable workspace. Start follow-up work independently or from linked records without retyping.
Show scope, record and status by the primary action. Show location on desktop and mobile. Use labeled touch navigation, one pane and visible back. Reflow at 360px without clipping.
Use search or filters. Distinguish results by parent or date. Back restores scope, filters, selection and scroll. Protect unsaved edits.
When empty show how to create the first record and a direct action. For no matches offer to clear filters. Never invent records, metrics or capabilities. Preserve permissions and sharing scope.
Prefer labeled inline forms or expandable details. Automated clicks may block showModal() focus. Avoid autofocus and scripted focus.
Give every control a visible effect. Link views by stable IDs. Derive counts and pending work from shared records. Refresh all affected views. Allow undo for destructive changes. On failure keep input and show what went wrong and how to retry.
Manual acceptance. Create a record, find it in another workspace, act on it, return and verify the status or count change and unrelated records intact. Check dated items under the chosen date. Automate only 2-8 offline steps without AI.`
}
