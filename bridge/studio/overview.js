function overview(s) {
  const { el, btn, cfg, brand } = s
  const row = (...items) => el('div', { class: 'row' }, items)
  const note = text => el('span', { class: 'muted' }, text)
  const panel = (...items) => el('section', { class: 'panel stack' }, items)
  const heading = text => el('h3', {}, text)
  const create = btn('新建' + cfg.entity, () => s.go('brands', { create: true }),
    brand ? 'secondary' : 'primary', { id: 'start-brand' })
  const names = s.db.brands.length
    ? el('div', { class: 'row overview-brand-names' }, note('全部' + cfg.entity),
        s.db.brands.map(b => el('span', { class: 'pill' }, b.name)))
    : null
  if (!brand) {
    s.main.append(panel(
      el('h2', {}, names ? '选择要处理的' + cfg.entity : '先新建' + cfg.entity),
      note('记录受众、事实与表达风格，再开始写稿。每个' + cfg.entity + '的稿件单独保存。'),
      row(names && btn('选择' + cfg.entity, () => s.go('brands'), 'primary'), create),
      names
    ))
    return
  }

  const today = s.today()
  const belongs = item => item.brandId === brand.id
  const docs = s.docs.filter(belongs).sort((a, b) => b.updated - a.updated)
  const drafts = docs.filter(d => d.status === 'draft')
  const approved = docs.filter(d => d.status === 'approved')
  const tasks = cfg.calendar ? s.tasks.filter(belongs) : []
  const pending = tasks.filter(t => t.status === 'planned').sort((a, b) => a.at.localeCompare(b.at))
  const day = t => t.at.slice(0, 10)
  const overdue = pending.filter(t => day(t) < today)
  const due = pending.filter(t => day(t) === today)
  const upcoming = pending.filter(t => day(t) > today)
  const unscheduled = approved.find(d => !tasks.some(t => t.docId === d.id))
  const openTask = t => s.go('calendar', { date: day(t), highlight: t.id })
  const edit = d => s.go('compose', { docId: d.id })
  const title = item => item.title || '未命名稿件'
  const start = f => s.go('compose', { format: f.id })
  const when = t => [t.at.replace('T', ' '), t.channel].filter(Boolean).join(' · ')

  function nextStep() {
    const task = overdue[0] || due[0]
    if (task) return [
      note(overdue.length ? '优先处理逾期待办' : '今日待办'),
      el('strong', {}, title(task)), note(when(task)),
      row(btn('查看安排', () => openTask(task), 'primary'))
    ]
    if (cfg.calendar && unscheduled) return [
      note('已定稿，尚未安排'), el('strong', {}, title(unscheduled)),
      row(btn('安排时间', () => s.go('calendar', { docId: unscheduled.id }), 'primary'))
    ]
    if (drafts.length) return [
      note('接着写最近的草稿'), el('strong', {}, title(drafts[0])),
      row(btn('继续编辑', () => edit(drafts[0]), 'primary'))
    ]
    return [
      el('strong', {}, docs.length ? '准备下一篇内容' : '开始第一篇创作'),
      note(cfg.focus), note('从下方选择创作形式。')
    ]
  }

  function timeline() {
    const sections = []
    function group(label, list) {
      if (!list.length) return
      sections.push(el('strong', {}, label + ' · ' + list.length))
      for (const task of list.slice(0, 3)) {
        sections.push(el('div', { class: 'ov-event stack' },
          note(when(task)), el('strong', {}, title(task)),
          row(btn('查看待办', () => openTask(task)),
            docs.some(d => d.id === task.docId)
              ? btn('查看原稿', () => s.go('library', { docId: task.docId })) : null)))
      }
      if (list.length > 3) sections.push(note('另有 ' + (list.length - 3) + ' 项，请在日历中查看。'))
    }
    group('逾期', overdue)
    group('今天', due)
    group('接下来', upcoming)
    return panel(row(heading('待办时间线'), btn('营销日历', () => s.go('calendar'))),
      note('今日 ' + today + ' · 逾期 ' + overdue.length + ' 项 · 今日待办 ' + due.length + ' 项'),
      sections.length ? sections : note('没有未完成的安排。可从内容库选择稿件添加排期。'))
  }

  function recent() {
    return panel(row(heading('最近稿件'), btn('全部稿件', () => s.go('library'))),
      docs.slice(0, 5).map(d => el('div', { class: 'ov-doc stack' },
        row(el('span', { class: 'pill' }, d.status === 'draft' ? '草稿' : '已定稿'),
          note(s.fmt(d.format).label + ' · ' + new Date(d.updated).toLocaleString('zh-CN', {
            year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
          }))),
        el('strong', {}, title(d)),
        row(d.status === 'draft'
          ? btn('继续编辑', () => edit(d))
          : btn('查看稿件', () => s.go('library', { docId: d.id })))
      )))
  }

  s.main.append(el('div', { class: 'stack' },
    panel(
      el('span', { class: 'eyebrow' }, '当前' + cfg.entity),
      row(el('h2', { id: 'active-brand-name' }, brand.name),
        btn('编辑资料', () => s.go('brands', { brandId: brand.id })),
        s.db.brands.length > 1 && btn('切换' + cfg.entity, () => s.go('brands')), create),
      names,
      docs.length ? row(el('strong', {}, '共 ' + docs.length + ' 篇'),
        note('草稿 ' + drafts.length), note('已定稿 ' + approved.length)) : null,
      el('div', { class: 'ov-next stack' }, heading('下一步'), nextStep())
    ),
    panel(heading('新建稿件'),
      cfg.topicsDesk && row(btn('从选题库开始',()=>s.go('topics')),
        note(s.db.topics.filter(t=>t.brandId===brand.id).length+' 个选题可用')),
      el('div', { class: 'ov-formats' }, cfg.formats.map(f =>
        el('div', { class: 'stack' }, btn('写' + f.label, () => start(f)), note(f.hint)))),
      cfg.topics.length ? row(note('选题参考'), cfg.topics.map(topic =>
        el('span', { class: 'pill' }, topic))) : null),
    el('div', { class: docs.length && cfg.calendar && tasks.length ? 'split' : 'stack' },
      cfg.calendar && tasks.length > 0 ? timeline() : null,
      docs.length ? recent() : null),
    row(cfg.calendar && !tasks.length ? btn('打开营销日历', () => s.go('calendar')) : null,
      cfg.insights && btn('查看与记录证据', () => s.go('insights')))
  ))
}
