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
  const minute = d => [String(d.getFullYear()).padStart(4, '0'), pad(d.getMonth() + 1), pad(d.getDate())].join('-') +
    'T' + pad(d.getHours()) + ':' + pad(d.getMinutes())
  // Round-trip local dates, including DST gaps and skipped calendar days.
  const localTime = at => typeof at === 'string' && valid(at.slice(0, 10)) && minute(new Date(at)) === at
  const when = at => at.replace('T', ' ')
  const plan = t => when(t.at) + ' · ' + t.channel
  const dirty = () => s.markDirty(true)
  const resultTask = tasks.find(t => t.id === params.resultId)
  const edit = tasks.find(t => t.id === params.taskId)
  const focus = tasks.find(t => t.id === params.highlight)
  const today = s.today()
  const date = (edit || resultTask || focus)?.at.slice(0, 10) || (valid(params.date) ? params.date : today)
  // Calendar labels come from local time. Step through civil dates without a DST-sensitive 24-hour offset.
  function weekOf(day) {
    const anchor = new Date(day)
    const monday = anchor.getUTCDate() - (anchor.getUTCDay() + 6) % 7
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(anchor)
      d.setUTCDate(monday + i)
      return d.toISOString().slice(0, 10)
    })
  }
  const week = weekOf(today)
  const weekly = params.week === true && week.includes(date)
  const go = data => s.go('calendar', { week: weekly, ...data })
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
      const matches = s.db.tasks.filter(t => belongs(t) && t.id === original.id)
      const current = matches[0]
      if (matches.length !== 1 || ['updated', 'at', 'channel', 'status', 'title', 'text', 'docId', 'format', 'execution', 'markedDoneAt']
        .some(key => original[key] !== current[key]))
        return s.notify('任务已变更，请重新打开日历核对。', 'error')
    }
    const nextDate = target ? target.at.slice(0, 10) : date
    if (weekly && !weekOf(s.today()).includes(nextDate)) message += '。新日期在本周之外，已切换到对应月份。'
    if (s.commit({ ...s.db, tasks: next }, message)) {
      s.markDirty(false)
      open(nextDate, target?.id)
    }
  }
  function replace(task, changes) {
    return s.db.tasks.map(t => t.id === task.id && belongs(t)
      ? { ...t, ...changes, updated: Date.now() } : t)
  }

  s.main.append(note(s.brand.name + ' · 按设备本地时间排期。请手动发布并标记完成，系统不会自动发布。'))
  function snapshot(t) {
    const preview = el('div')
    const toggle = event => {
      // Disconnect the player on collapse. Its playback timer also stops on page leave.
      preview.replaceChildren()
      if (event.currentTarget.open && s.live() && typeof t.format === 'string' && t.format &&
          typeof s.media === 'function') preview.append(s.media(t.format, t.title, t.text))
    }
    return el('details', { onToggle: toggle }, el('summary', {}, '查看稿件快照'),
      body(t.text), btn('手动复制正文', () => s.share(t.text)), preview)
  }
  const completed = () => ({ status: 'done', markedDoneAt: Date.now() })
  const recorded = t => typeof t.execution?.text === 'string' && t.execution.text.trim() &&
    typeof t.execution.at === 'string' && typeof t.execution.planAt === 'string' && typeof t.execution.channel === 'string'
  const originalPlan = t => recorded(t) && (t.execution.planAt !== t.at || t.execution.channel !== t.channel)
    ? note('记录时的安排 · ' + when(t.execution.planAt) + ' · ' + t.execution.channel) : null

  if (params.resultId) {
    const task = resultTask
    if (!task || (task.execution != null && !recorded(task))) {
      s.main.append(s.empty('无法编辑执行结果', task ? '现有记录格式无法识别，已保留原数据。' : '找不到该任务。', back()))
      return
    }
    const prior = task.execution
    const done = task.status === 'done'
    const at = el('input', { type: 'datetime-local', required: true, min: '0001-01-01T00:00', onInput: dirty, onChange: dirty,
      max: '9999-12-31T23:59', value: prior?.at || minute(new Date()) })
    const text = el('textarea', { rows: 5, value: prior?.text || '', onInput: dirty,
      placeholder: '填写实际操作、反馈或未完成的原因' })
    function store(event) {
      event.preventDefault()
      if (!s.live()) return
      if (!text.value.trim()) return s.notify('请填写执行结果。无需记录时可返回日历直接标记完成。', 'error')
      if (!localTime(at.value) || Date.parse(at.value) > Date.now())
        return s.notify('请填写有效的本地执行时间，不能晚于现在。', 'error')
      const finish = !done && event.submitter?.value === 'done'
      const execution = { ...prior, text: text.value.trim(), at: at.value, updated: Date.now(),
        planAt: prior?.planAt ?? task.at, channel: prior?.channel ?? task.channel }
      const changes = finish ? { execution, ...completed() } : { execution }
      save(replace(task, changes), finish ? '已记录结果并标记完成' : '本页已登记执行结果，保存结果请看页面提示', task, task)
    }
    s.main.append(el('form', { class: 'panel stack', onSubmit: store },
      el('h2', {}, prior ? '编辑执行结果' : '记录执行结果'),
      el('strong', {}, task.title), note('计划 · ' + plan(task)), originalPlan(task), snapshot(task),
      s.field('实际执行时间', at), s.field('执行结果', text),
      note('结果仅供记录，不会向渠道发送内容。关闭预览前请先保存。'),
      row(el('button', { type: 'submit', class: 'primary' }, '保存结果'),
        !done && el('button', { type: 'submit', value: 'done' }, '保存并标记完成'),
        btn('取消编辑', () => open(date, task.id)))))
    return
  }

  if (params.taskId || params.docId) {
    const initial = approved.find(d => d.id === params.docId)
    if (params.taskId && !edit || !params.taskId && params.docId && !initial) {
      s.main.append(s.empty('无法打开排期', params.taskId ? '找不到该任务。' :
        '请从内容库选择有正文的已审定稿件。', row(back(), library())))
      return
    }
    const preview = body('')
    let manualChannel = false
    const defaultChannel = doc => s.targetChannel(doc) || s.cfg.channels[0] || ''
    const pick = el('select', {
      onChange: () => {
        preview.textContent = source()?.text || ''
        if (!manualChannel && !edit) channel.value = defaultChannel(source())
      }
    }, approved.map(d => el('option', { value: d.id }, s.fmt(d.format).label + ' · ' + d.title)))
    if (initial) pick.value = initial.id
    const source = () => edit || approved.find(d => d.id === pick.value)
    preview.textContent = source().text
    const time = el('input', { type: 'datetime-local', required: true,
      min: '0001-01-01T00:00', max: '9999-12-31T23:59', value: edit?.at || date + 'T09:00' })
    const channel = el('input', { required: true, value: edit?.channel ?? defaultChannel(source()),
      onInput: () => { manualChannel = true } })
    function submit(event) {
      event.preventDefault()
      if (!s.live()) return
      const at = time.value
      const doc = source()
      if (!doc || !channel.value.trim()) return s.notify('请选择稿件并填写渠道。', 'error')
      if (!localTime(at))
        return s.notify('请选择有效的本地日期和时间。', 'error')
      const changes = { at, channel: channel.value.trim() }
      if (edit) return save(replace(edit, changes), '已更新排期', edit, { ...edit, ...changes })
      const current = s.db.docs.find(d => belongs(d) && d.id === doc.id)
      if (!current || !eligible(current) || current.title !== doc.title || current.text !== doc.text || current.format !== doc.format)
        return s.notify('稿件或审核状态已变更，请重新核对定稿。', 'error')
      const task = {
        ...changes, id: s.uid(), brandId, docId: doc.id, title: doc.title,
        text: doc.text, format: doc.format, status: 'planned', updated: Date.now()
      }
      save([...s.db.tasks, task], '已加入待办', null, task)
    }
    s.main.append(el('form', { class: 'panel stack', onInput: dirty, onChange: dirty, onSubmit: submit },
      el('h2', {}, edit ? '调整排期' : '新建排期'),
      edit ? el('strong', {}, edit.title) : s.field('已审定稿件', pick),
      s.field('计划时间', time), s.field('发布渠道', channel),
      row(s.cfg.channels.map(c => btn(c, () => { channel.value = c; manualChannel = true; dirty() }))),
      note(edit ? '改期保留原有快照、执行结果和完成状态。' : '保存时会保留以下正文和标题，后续编辑原稿不会影响排期。'),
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
  const ordered = tasks.filter(t => !weekly || week.includes(t.at.slice(0, 10))).sort((a, b) => a.at.localeCompare(b.at))
  const pending = ordered.filter(t => t.status === 'planned')
  const dates = weekly ? week : Array.from({ length: last.getUTCDate() }, (_, i) => prefix + pad(i + 1))
  if (!weekly) for (let i = 0; i < offset; i++) days.append(el('span'))
  for (const key of dates) {
    const count = ordered.filter(t => t.at.startsWith(key)).length
    const left = pending.filter(t => t.at.startsWith(key)).length
    const cell = btn(String(Number(key.slice(8))), () => go({ date: key, focusDay: true }), key === date ? 'primary' : 'secondary', {
      'aria-label': key + '，共' + count + '项，待办' + left + '项',
      'aria-pressed': String(key === date), 'aria-current': key === today ? 'date' : 'false'
    })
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
  const originals = new Set(s.docs.filter(belongs).map(d => d.id))
  function card(t) {
    const done = t.status === 'done'
    const highlighted = t === focus
    return el('article', { class: highlighted ? 'card stack highlighted' : 'card stack', tabindex: '-1' },
      row(el('strong', {}, t.at.slice(11)), t.channel, status(t)),
      el('h3', {}, t.title),
      snapshot(t),
      t.docId && originals.has(t.docId) && row(btn('查看原稿', () => s.go('library', {
        docId: t.docId, calendarReturn: { brandId, date, week: weekly, highlight: t.id }
      }))),
      recorded(t) ? el('div', { class: 'stack' },
        el('strong', {}, '执行结果 · ' + when(t.execution.at)), originalPlan(t), el('pre', {}, t.execution.text))
        : t.execution != null ? note('现有记录格式无法识别，已保留原数据。') : done && note('未填写执行结果。'),
      done && Number.isFinite(t.markedDoneAt) && note('标记完成时间 · ' + when(minute(new Date(t.markedDoneAt)))),
      row(btn(recorded(t) ? '编辑结果' : '记录结果', () => go({ resultId: t.id })),
        btn(done ? '恢复待办' : '标记完成', () =>
          save(replace(t, done ? { status: 'planned' } : completed()),
            done ? (recorded(t) ? '已恢复待办，保留执行结果' : '已恢复待办') : '已标记完成', t, t),
          done ? 'secondary' : 'primary'),
        btn('改期', () => go({ taskId: t.id })),
        btn('取消计划', () => s.confirm('取消「' + t.title + '」在 ' + t.at.replace('T', ' ') +
          ' 的计划？将删除这条安排、稿件快照' + (t.execution != null ? '和执行结果' : '') + '，保留原稿。', () => {
            if (s.live()) save(s.db.tasks.filter(x => x.id !== t.id || !belongs(x)), '已取消计划', t)
          }), 'danger')))
  }
  const selected = ordered.filter(t => t.at.startsWith(date))
  const heading = el('h2', { tabindex: '-1' }, date)
  const add = () => go({ date, docId: approved[0].id })
  s.main.append(
    el('div', { class: 'row', role: 'group', 'aria-label': '日历视图' },
      btn('月视图', () => go({ week: false, date }), 'secondary', { 'aria-pressed': String(!weekly) }),
      btn('本周', () => go({ week: true, date: s.today() }), 'secondary', { 'aria-pressed': String(weekly) })),
    el('div', { class: 'split' },
      stack(el('h2', {}, weekly ? '本周排期' : year + ' 年 ' + month + ' 月'),
        weekly ? note(week[0] + ' 至 ' + week[6] + ' · 周一至周日，按排期日期筛选。')
          : row(btn('上个月', () => move(-1), 'secondary', { disabled: prefix === '0001-01-' }),
            btn('今天', () => open(s.today())),
            btn('下个月', () => move(1), 'secondary', { disabled: prefix === '9999-12-' })),
        weekly && note('按排期统计 · 共 ' + ordered.length + ' 项，待办 ' + pending.length + ' 项，已完成 ' +
          ordered.filter(t => t.status === 'done').length + ' 项'),
        days, note('日期下方显示待办数，✓ 表示当天全部完成。')),
      stack(row(heading, approved.length ? btn('新建排期', add, 'primary') : null),
        !approved.length && s.empty('需要已审定稿件', '审定后即可新建排期。', library()),
        selected.length ? selected.map(card) : note('当天没有安排。'))),
    stack(el('h2', {}, (weekly ? '本周待办 · ' : '全部待办 · ') + pending.length),
      pending.length ? pending.map(t => row(status(t),
        btn(plan(t) + ' · ' + t.title, () => open(t.at.slice(0, 10), t.id)),
        btn('改期', () => go({ taskId: t.id })))) : note('暂无待办。')))
  // A result survives rescheduling and reopening. Completion alone has no execution date.
  const recordDate = t => recorded(t) && localTime(t.execution.at) ? t.execution.at : t.at
  const records = weekly
    ? tasks.filter(t => (recorded(t) || t.status === 'done') && week.includes(recordDate(t).slice(0, 10)))
      .sort((a, b) => recordDate(b).localeCompare(recordDate(a)))
    : ordered.filter(t => recorded(t) || t.status === 'done').reverse()
  if (weekly || records.length) s.main.append(stack(el('h2', {}, (weekly ? '本周执行记录 · ' : '执行记录 · ') + records.length),
    weekly && note('按实际执行时间倒序，缺少有效执行时间时按排期日期。'),
    records.length ? records.map(t => row(status(t),
      btn('查看记录 · ' + plan(t) + ' · ' + t.title, () => open(t.at.slice(0, 10), t.id)),
      note(recorded(t) ? '执行时间 · ' + when(t.execution.at) : '未填写执行结果'))) : note('本周暂无执行记录。')))
  if (focus || params.focusDay) {
    const target = focus ? s.main.querySelector('.highlighted') : heading
    // Navigation resets scroll after render. Ignore superseded routes and inactive previews.
    queueMicrotask(() => {
      if (!s.live() || !target.isConnected || !document.hasFocus()) return
      target.focus({ preventScroll: true })
      if (document.activeElement === target) target.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
  } else if (params.highlight) s.notify('当前客户下未找到该任务。', 'error')
  if (badges.length || weekly) {
    // Edit forms return above. Only roll the read-only week forward, leaving active inputs intact.
    let current = today
    const tick = () => {
      if (weekly && current !== s.today()) {
        current = s.today()
        if (!week.includes(current)) return go({ week: true, date: current })
        days.querySelectorAll('button').forEach((cell, i) =>
          cell.setAttribute('aria-current', week[i] === current ? 'date' : 'false'))
      }
      badges.forEach(update => update())
    }
    const timer = setInterval(tick, 15000)
    s.onLeave(() => clearInterval(timer))
    tick()
  }
}
