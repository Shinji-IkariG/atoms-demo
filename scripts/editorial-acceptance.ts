import { expect, type FrameLocator, type Locator } from '@playwright/test'

type Draft = { kind: string; title: string; body: string; revision: string }
export type EditorialData = {
  brand: string
  drafts: readonly [Draft, Draft]
  date: string
  newDate: string
}

// Trusted integration configuration for a disposable, offline preview with AI disabled.
// Row actions are relative to their record. Dates are ISO input values.
export type EditorialSelectors = {
  brandName: string
  saveBrand: string
  brandRow: string
  newDraft: string
  brandSelect: string
  kindSelect: string
  title: string
  body: string
  saveDraft: string
  library: string
  draftRow: string
  edit: string
  schedule: string
  date: string
  saveDate: string
  calendar: string
  day: (date: string) => string
  event: string
  reschedule: string
  complete: string
  completed: string
  timeout?: number
}

export async function checkEditorial(frame: FrameLocator, s: EditorialSelectors, data: EditorialData): Promise<void> {
  const { brand, drafts, date, newDate } = data
  const [first, second] = drafts
  if (!brand.trim() || !date || !newDate || date === newDate ||
      first.title.trim() === second.title.trim() || first.kind.trim() === second.kind.trim() ||
      drafts.some(d => !d.kind.trim() || !d.title.trim() || !d.body.trim() ||
        !d.revision.trim() || d.body === d.revision)) {
    throw new Error('Expected a brand, two distinct editable drafts and two different dates')
  }

  const options = { timeout: s.timeout ?? 5000 }
  const field = (selector: string) => frame.locator(selector)
  const click = (selector: string, scope: FrameLocator | Locator = frame) => scope.locator(selector).click(options)
  const record = (rows: Locator, title: string) => rows.filter({ hasText: title })
  const row = (draft: Draft) => record(field(s.draftRow), draft.title)
  const event = (day: string) => record(field(s.day(day)).locator(s.event), first.title)
  const verify = async (draft: Draft, body: string) => {
    const item = row(draft)
    for (const text of [draft.title, brand, draft.kind]) {
      await expect(item.getByText(text, { exact: true })).toBeVisible(options)
    }
    await click(s.edit, item)
    await expect(field(s.title)).toHaveValue(draft.title, options)
    await expect(field(s.body)).toHaveValue(body, options)
  }

  await field(s.brandName).fill(brand, options)
  await click(s.saveBrand)
  await expect(record(field(s.brandRow), brand)).toBeVisible(options)
  for (const draft of drafts) {
    await click(s.newDraft)
    await field(s.brandSelect).selectOption({ label: brand }, options)
    await field(s.kindSelect).selectOption({ label: draft.kind }, options)
    await field(s.title).fill(draft.title, options)
    await field(s.body).fill(draft.body, options)
    await click(s.saveDraft)
    await click(s.library)
    await verify(draft, draft.body)
    await field(s.body).fill(draft.revision, options)
    await click(s.saveDraft)
  }
  for (const draft of drafts) {
    await click(s.library)
    await verify(draft, draft.revision)
  }
  await click(s.library)
  await click(s.schedule, row(first))
  await field(s.date).fill(date, options)
  await click(s.saveDate)
  await click(s.calendar)
  await expect(event(date)).toBeVisible(options)
  await click(s.reschedule, event(date))
  await field(s.date).fill(newDate, options)
  await click(s.saveDate)
  await click(s.calendar)
  await expect(event(newDate)).toBeVisible(options)
  await expect(field(s.day(date))).toBeAttached(options)
  await expect(event(date)).toHaveCount(0, options)
  const done = event(newDate).locator(s.completed)
  await expect(done).toBeHidden(options)
  await click(s.complete, event(newDate))
  await expect(done).toBeVisible(options)
}
