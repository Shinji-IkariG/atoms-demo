function calendar(s) {
  const { el, btn, params, tasks, docs } = s
  const pad = n => String(n).padStart(2, '0')
  const valid = d => /^\d{4}-\d\d-\d\d$/.test(d) && d >= '0001-01-01' &&
    Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d)
  const edit = tasks.find(t => t.id === params.taskId)
  const approved = docs.filter(d => d.status === 'approved' && d.text.trim())
  const today = s.today()
  const date = edit ? edit.at.slice(0, 10) : valid(params.date) ? params.date : today
  const go = data => s.go('calendar', data)
  const open = date => go({ date })
  const row = (...nodes) => el('div', { class: 'row' }, nodes)
  const stack = (...nodes) => el('section', { class: 'panel stack' }, nodes)
  const note = text => el('p', { class: 'muted' }, text)
  const body = text => el('div', { class: 'snapshot' }, text)
  const library = () => btn('前往内容库', () => s.go('library'))
  const back = () => btn('返回日历', () => open(date))
  function save(next, message, target = date) {
    if (s.commit({ ...s.db, tasks: next }, message)) {
      s.markDirty(false)
      open(target)
    }
  }
  function replace(task, changes) {
    return s.db.tasks.map(t => t.id === task.id && t.brandId === s.brand.id
      ? { ...t, ...changes, updated: Date.now() } : t)
  }

  s.main.append(note(s.brand.name + ' · 按设备本地时间排期。请手动发布并标记完成，系统不会自动发布。'))
  if (params.taskId || params.docId) {
    const initial = approved.find(d => d.id === params.docId)
    if (params.taskId && !edit || !params.taskId && params.docId && !initial) {
      s.main.append(s.empty('无法打开排期', params.taskId ? '找不到该任务。' :
        '请从内容库选择有正文的已审定稿件。', row(back(), library())))
      return
    }
    const preview = body('')
    const pick = el('select', { value: (initial || approved[0])?.id || '',
      onChange: () => { preview.textContent = source()?.text || '' }
    }, approved.map(d => el('option', { value: d.id }, s.fmt(d.format).label + ' · ' + d.title)))
    const source = () => edit || approved.find(d => d.id === pick.value)
    preview.textContent = source().text
    const time = el('input', { type: 'datetime-local', required: true,
      min: '0001-01-01T00:00', max: '9999-12-31T23:59', value: edit?.at || date + 'T09:00' })
    const channel = el('input', { required: true, value: edit?.channel || s.cfg.channels[0] || '' })
    const dirty = () => s.markDirty(true)
    function submit(event) {
      event.preventDefault()
      const at = time.value
      const local = new Date(at)
      const doc = source()
      if (!doc || !channel.value.trim()) return s.notify('请选择稿件并填写渠道。', 'error')
      if (!valid(at.slice(0, 10)) || at.slice(11) !== pad(local.getHours()) + ':' + pad(local.getMinutes()))
        return s.notify('请选择有效的本地日期和时间。', 'error')
      const changes = { at, channel: channel.value.trim() }
      const next = edit ? replace(edit, changes) : [...s.db.tasks, {
        ...changes, id: s.uid(), brandId: s.brand.id, docId: doc.id, title: doc.title,
        text: doc.text, status: 'planned', updated: Date.now()
      }]
      save(next, edit ? '已更新排期' : '已加入待办', at.slice(0, 10))
    }
    s.main.append(el('form', { class: 'panel stack', onInput: dirty, onChange: dirty, onSubmit: submit },
      el('h2', {}, edit ? '调整排期' : '新建排期'),
      edit ? el('strong', {}, edit.title) : s.field('已审定稿件', pick),
      s.field('计划时间', time), s.field('发布渠道', channel),
      row(s.cfg.channels.map(c => btn(c, () => { channel.value = c; dirty() }))),
      note(edit ? '改期保留原有快照和完成状态。' : '保存时会保留以下正文和标题，后续编辑原稿不会影响排期。'),
      preview, row(el('button', { type: 'submit', class: 'primary' }, edit ? '保存调整' : '保存排期'), back())))
    return
  }

  const [year, month] = date.split('-').map(Number)
  const prefix = date.slice(0, 8)
  const first = new Date(prefix + '01')
  const offset = (first.getUTCDay() + 6) % 7
  const last = new Date(first)
  last.setUTCMonth(month, 0)
  function move(delta) {
    const start = new Date(first)
    start.setUTCMonth(month - 1 + delta)
    open(start.toISOString().slice(0, 10))
  }
  const days = el('div', { class: 'days' }, Array.from('一二三四五六日', d => el('span', {}, d)))
  const ordered = [...tasks].sort((a, b) => a.at.localeCompare(b.at))
  const pending = ordered.filter(t => t.status === 'planned')
  for (let i = 1; i <= last.getUTCDate(); i++) {
    const key = prefix + pad(i)
    const count = ordered.filter(t => t.at.startsWith(key)).length
    const left = pending.filter(t => t.at.startsWith(key)).length
    const cell = btn(String(i), () => open(key), key === date ? 'primary' : 'secondary', {
      'aria-label': key + '，共' + count + '项，待办' + left + '项',
      'aria-pressed': String(key === date), 'aria-current': key === today ? 'date' : 'false'
    })
    if (i === 1) for (let j = 0; j < offset; j++) days.append(el('span'))
    cell.append(el('small', {}, left ? String(left) : count ? '✓' : ''))
    days.append(cell)
  }
  const badges = []
  function status(t) {
    const badge = el('span', { class: 'pill' }, '已完成')
    if (t.status === 'planned') badges.push(() => {
      const due = Date.parse(t.at) <= Date.now()
      badge.textContent = due ? '已到期' : '待办'
      badge.classList.toggle('due', due)
    })
    return badge
  }
  function card(t) {
    const done = t.status === 'done'
    return el('article', { class: 'card stack' },
      row(el('strong', {}, t.at.slice(11)), t.channel, status(t)),
      el('h3', {}, t.title),
      el('details', {}, el('summary', {}, '查看稿件快照'), body(t.text),
        btn('手动复制正文', () => s.share(t.text))),
      row(btn(done ? '恢复待办' : '标记完成', () =>
        save(replace(t, { status: done ? 'planned' : 'done' }), done ? '已恢复待办' : '已标记完成'),
      done ? 'secondary' : 'primary'),
      btn('改期', () => go({ taskId: t.id })),
      btn('取消计划', () => s.confirm('取消「' + t.title + '」在 ' + t.at.replace('T', ' ') +
        ' 的计划？将删除这条记录和快照，保留原稿。', () => {
          if (s.live()) save(s.db.tasks.filter(x => x.id !== t.id || x.brandId !== s.brand.id), '已取消计划')
        }), 'danger')))
  }
  const selected = ordered.filter(t => t.at.startsWith(date))
  const add = () => go({ date, docId: approved[0].id })
  s.main.append(el('div', { class: 'split' },
    stack(el('h2', {}, year + ' 年 ' + month + ' 月'),
      row(btn('上个月', () => move(-1), 'secondary', { disabled: prefix === '0001-01-' }),
        btn('今天', () => open(today)),
        btn('下个月', () => move(1), 'secondary', { disabled: prefix === '9999-12-' })),
      days, note('日期下方显示待办数，✓ 表示当天全部完成。')),
    stack(row(el('h2', {}, date), approved.length ? btn('新建排期', add, 'primary') : null),
      !approved.length && s.empty('需要已审定稿件', '审定后即可新建排期。', library()),
      selected.length ? selected.map(card) : note('当天没有安排。'))),
    stack(el('h2', {}, '全部待办 · ' + pending.length),
      pending.length ? pending.map(t => row(status(t),
        btn(t.at.replace('T', ' ') + ' · ' + t.channel + ' · ' + t.title, () => open(t.at.slice(0, 10))),
        btn('改期', () => go({ taskId: t.id })))) : note('暂无待办。')))
  if (badges.length) {
    const tick = () => badges.forEach(update => update())
    tick()
    const timer = setInterval(tick, 15000)
    s.onLeave(() => clearInterval(timer))
  }
}
