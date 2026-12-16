import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from '@playwright/test'
import { checkEditorial, type EditorialData, type EditorialSelectors } from '../scripts/editorial-acceptance.ts'

const data: EditorialData = {
  brand: '虚构星环社',
  drafts: [
    { kind: '简讯', title: '蓝月样稿', body: '初稿甲', revision: '改稿甲' },
    { kind: '脚本', title: '纸星样稿', body: '初稿乙', revision: '改稿乙' },
  ],
  date: '2032-04-10', newDate: '2032-04-12',
}
const selectors: EditorialSelectors = {
  brandName: '#name', saveBrand: '#add', brandRow: 'aside', newDraft: '#create',
  brandSelect: '#brand', kindSelect: '#kind', title: '#title', body: 'textarea',
  saveDraft: '#save', library: '#library', draftRow: 'article', edit: '.edit',
  schedule: '.plan', date: '#date', saveDate: '#set', calendar: '#calendar',
  day: date => `[data-day="${date}"]`, event: 'section', reschedule: '.move',
  complete: '.finish', completed: 'strong', timeout: 1200,
}

const fixture = `
<input id=name><button id=add>Add</button><aside></aside>
<button id=create>New</button><select id=brand></select>
<select id=kind><option>简讯</option><option>脚本</option></select>
<input id=title><textarea></textarea><button id=save>Save</button>
<button id=library>Library</button><main></main>
<input type=date id=date><button id=set>Set</button><button id=calendar>Calendar</button>
<div data-day="2032-04-10"></div><div data-day="2032-04-12"></div>
<script>
const $ = selector => document.querySelector(selector)
let current, planned
const drafts = []
$('#add').onclick = () => {
  const name = $('#name').value
  $('aside').textContent = name
  $('#brand').add(new Option(name))
}
$('#create').onclick = () => { current = null }
$('#save').onclick = () => {
  if (!current) drafts.push(current = {})
  if (!window.loseEdit || !current.body || current.kind !== '脚本')
    Object.assign(current, { title: $('#title').value, body: $('textarea').value,
      kind: $('#kind').value, brand: $('#brand').value })
}
$('#library').onclick = () => {
  $('main').replaceChildren()
  for (const draft of drafts) {
    const row = document.createElement('article')
    for (const value of [draft.title, draft.brand, draft.kind]) {
      const span = document.createElement('span')
      span.textContent = value
      row.append(span)
    }
    row.insertAdjacentHTML('beforeend', '<button class=edit>Edit</button><button class=plan>Plan</button>')
    row.querySelector('.edit').onclick = () => {
      current = draft
      $('#title').value = draft.title
      $('textarea').value = draft.body
      $('#kind').value = draft.kind
    }
    row.querySelector('.plan').onclick = () => { planned = draft }
    $('main').append(row)
  }
}
$('#set').onclick = () => { planned.date = $('#date').value }
$('#calendar').onclick = () => {
  if (!window.keepOld) document.querySelectorAll('section').forEach(node => node.remove())
  const entry = document.createElement('section')
  entry.textContent = planned.title
  entry.insertAdjacentHTML('beforeend', '<button class=move>Move</button><button class=finish>Finish</button>')
  entry.querySelector('.move').onclick = () => { planned = drafts.find(d => d.date) }
  entry.querySelector('.finish').onclick = () => {
    if (!window.ignoreFinish) entry.insertAdjacentHTML('beforeend', '<strong>Done</strong>')
  }
  $('[data-day="' + planned.date + '"]').append(entry)
  planned = null
}
</script>`

test('offline editorial acceptance', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  for (const fault of ['', 'loseEdit', 'keepOld', 'ignoreFinish']) {
    await t.test(fault || 'complete workflow', async t => {
      const page = await browser.newPage({ offline: true })
      t.after(() => page.close())
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      await page.setContent('<iframe sandbox="allow-scripts"></iframe>')
      await page.locator('iframe').evaluate((el, html) => {
        (el as HTMLIFrameElement).srcdoc = html
      }, `<script>window["${fault}"]=true</script>` + fixture)
      const frame = page.frameLocator('iframe')
      await assert.rejects(checkEditorial(frame, selectors, { ...data, newDate: data.date }), /different dates/)
      const run = checkEditorial(frame, selectors, data)
      if (fault === 'loseEdit') await assert.rejects(run, /toHaveValue/)
      else if (fault === 'keepOld') await assert.rejects(run, /toHaveCount/)
      else if (fault) await assert.rejects(run, /strong/)
      else await run
      assert.deepEqual(errors, [])
    })
  }
})
