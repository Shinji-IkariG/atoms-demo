function calendar(s) {
  const { el, btn, params } = s
  const brandId = s.brand?.id
  const active = () => brandId && s.brand?.id === brandId && s.db.active === brandId &&
    s.db.brands.some(b => b.id === brandId)
  if (!active()) {
    s.main.append(s.empty('请先选择当前客户或品牌', '选择后再查看排期。', btn('选择', () => s.go('brands'))))
    return
  }
  const belongs = item => item.brandId === brandId
  const tasks = s.tasks.filter(belongs).map(t => ({ ...t }))
  const eligible = d => belongs(d) && d.status === 'approved' && d.text.trim()
  const approved = s.db.docs.filter(eligible).map(d => ({ ...d }))
  const pad = n => String(n).padStart(2, '0')
  const valid = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && d >= '0001-01-01' &&
    Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d)
  const edit = tasks.find(t => t.id === params.taskId)
  const focus = tasks.find(t => t.id === params.highlight)
  const today = s.today()
  const date = (edit || focus)?.at.slice(0, 10) || (valid(params.date) ? params.date : today)
  const go = data => s.go('calendar', data)
  const open = (date, highlight) => go({ date, highlight })
  const row = (...nodes) => el('div', { class: 'row' }, nodes)
  const stack = (...nodes) => el('section', { class: 'panel stack' }, nodes)
  const note = text => el('p', { class: 'muted' }, text)
  const body = text => el('div', { class: 'snapshot' }, text)
  const library = () => btn('前往内容库', () => s.go('library'))
  const back = () => btn('返回日历', () => open(date, edit?.id))
  function save(next, message, original, target) {
    if (!s.live()) return
    if (!active()) return s.notify('当前客户已变更，请重新打开日历。', 'error')
    if (original) {
      const current = s.db.tasks.find(t => belongs(t) && t.id === original.id)
      if (!current || ['updated', 'at', 'channel', 'status', 'title', 'text', 'docId']
        .some(key => original[key] !== current[key]))
        return s.notify('任务已变更，请重新打开日历核对。', 'error')
    }
    if (s.commit({ ...s.db, tasks: next }, message)) {
      s.markDirty(false)
      open(target ? target.at.slice(0, 10) : date, target?.id)
    }
  }
  function replace(task, changes) {
    return s.db.tasks.map(t => t.id === task.id && belongs(t)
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
    const pick = el('select', {
      onChange: () => { preview.textContent = source()?.text || '' }
    }, approved.map(d => el('option', { value: d.id }, s.fmt(d.format).label + ' · ' + d.title)))
    if (initial) pick.value = initial.id
    const source = () => edit || approved.find(d => d.id === pick.value)
    preview.textContent = source().text
    const time = el('input', { type: 'datetime-local', required: true,
      min: '0001-01-01T00:00', max: '9999-12-31T23:59', value: edit?.at || date + 'T09:00' })
    const channel = el('input', { required: true, value: edit?.channel || s.cfg.channels[0] || '' })
    const dirty = () => s.markDirty(true)
    function submit(event) {
      event.preventDefault()
      if (!s.live()) return
      const at = time.value
      const local = new Date(at)
      const doc = source()
      if (!doc || !channel.value.trim()) return s.notify('请选择稿件并填写渠道。', 'error')
      // Local dates can normalize across a DST gap or even a skipped calendar day.
      const localDay = [String(local.getFullYear()).padStart(4, '0'),
        pad(local.getMonth() + 1), pad(local.getDate())].join('-')
      if (!valid(localDay) || at !== localDay + 'T' + pad(local.getHours()) + ':' + pad(local.getMinutes()))
        return s.notify('请选择有效的本地日期和时间。', 'error')
      const changes = { at, channel: channel.value.trim() }
      if (edit) return save(replace(edit, changes), '已更新排期', edit, { ...edit, ...changes })
      const current = s.db.docs.find(d => belongs(d) && d.id === doc.id)
      if (!current || !eligible(current) || current.title !== doc.title || current.text !== doc.text)
        return s.notify('稿件或审核状态已变更，请重新核对定稿。', 'error')
      const task = {
        ...changes, id: s.uid(), brandId, docId: doc.id, title: doc.title,
        text: doc.text, status: 'planned', updated: Date.now()
      }
      save([...s.db.tasks, task], '已加入待办', null, task)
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
      const due = Date.parse(t.at) < Date.now()
      badge.textContent = due ? '已逾期' : '待办'
      badge.classList.toggle('due', due)
    })
    return badge
  }
  function card(t) {
    const done = t.status === 'done'
    const highlighted = t === focus
    return el('article', { class: highlighted ? 'card stack highlighted' : 'card stack', tabindex: '-1' },
      row(el('strong', {}, t.at.slice(11)), t.channel, status(t)),
      el('h3', {}, t.title),
      el('details', {}, el('summary', {}, '查看稿件快照'), body(t.text),
        btn('手动复制正文', () => s.share(t.text))),
      row(btn(done ? '恢复待办' : '标记完成', () =>
        save(replace(t, { status: done ? 'planned' : 'done' }), done ? '已恢复待办' : '已标记完成', t, t),
      done ? 'secondary' : 'primary'),
      btn('改期', () => go({ taskId: t.id })),
      btn('取消计划', () => s.confirm('取消「' + t.title + '」在 ' + t.at.replace('T', ' ') +
        ' 的计划？将删除这条记录和快照，保留原稿。', () => {
          if (s.live()) save(s.db.tasks.filter(x => x.id !== t.id || !belongs(x)), '已取消计划', t)
        }), 'danger')))
  }
  const selected = ordered.filter(t => t.at.startsWith(date))
  const add = () => go({ date, docId: approved[0].id })
  s.main.append(el('div', { class: 'split' },
    stack(el('h2', {}, year + ' 年 ' + month + ' 月'),
      row(btn('上个月', () => move(-1), 'secondary', { disabled: prefix === '0001-01-' }),
        btn('今天', () => open(s.today())),
        btn('下个月', () => move(1), 'secondary', { disabled: prefix === '9999-12-' })),
      days, note('日期下方显示待办数，✓ 表示当天全部完成。')),
    stack(row(el('h2', {}, date), approved.length ? btn('新建排期', add, 'primary') : null),
      !approved.length && s.empty('需要已审定稿件', '审定后即可新建排期。', library()),
      selected.length ? selected.map(card) : note('当天没有安排。'))),
    stack(el('h2', {}, '全部待办 · ' + pending.length),
      pending.length ? pending.map(t => row(status(t),
        btn(t.at.replace('T', ' ') + ' · ' + t.channel + ' · ' + t.title, () => open(t.at.slice(0, 10), t.id)),
        btn('改期', () => go({ taskId: t.id })))) : note('暂无待办。')))
  if (focus) {
    const target = s.main.querySelector('.highlighted')
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'center' })
  } else if (params.highlight) s.notify('当前客户下未找到该任务。', 'error')
  if (badges.length) {
    const tick = () => badges.forEach(update => update())
    tick()
    const timer = setInterval(tick, 15000)
    s.onLeave(() => clearInterval(timer))
  }
}
