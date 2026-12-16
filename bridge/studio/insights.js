function insights(s) {
  if (!s.cfg.insights || !s.brand) return
  const { el, field, btn } = s
  const brandId = s.brand.id
  let today = s.today()
  const question = el('textarea', { required: true, rows: 2, maxlength: 600 })
  const source = el('input', { required: true, maxlength: 120 })
  const date = el('input', { type: 'date', required: true, value: today, max: today })
  const mentioned = el('select', { required: true },
    el('option', { value: '' }, '请选择'),
    el('option', { value: 'yes' }, '已提及'),
    el('option', { value: 'no' }, '未提及'))
  const note = el('textarea', { rows: 3, maxlength: 2000 })
  function dirty() {
    return !!(question.value || source.value || note.value || mentioned.value || date.value !== today || date.validity.badInput)
  }
  function track() {
    s.markDirty(dirty())
  }
  function save(event) {
    event.preventDefault()
    if (!s.live()) return
    for (const [control, message] of [
      [question, '请输入用户的实际问题'],
      [source, '请填写回答来源'],
      [date, '请选择记录日期'],
      [mentioned, '请选择回答是否提及' + s.brand.name]
    ]) {
      if (!control.value.trim() || !control.validity.valid) {
        control.focus()
        s.notify(message, 'error')
        return
      }
    }
    const record = {
      id: s.uid(), brandId, question: question.value.trim(), source: source.value.trim(),
      date: date.value, mentioned: mentioned.value === 'yes', note: note.value.trim()
    }
    if (s.commit({ ...s.db, signals: [record, ...s.db.signals] }, '本页已登记回答，保存结果请看页面提示')) {
      clearForm()
      refreshRecords()
      if (!matches(record)) s.notify('本页已登记回答，当前筛选条件下不可见。保存结果请看页面提示。')
    }
  }
  function clearForm() {
    form.reset()
    date.value = today
    track()
  }
  const form = el('form', { class: 'panel stack', onSubmit: save, onInput: track, onChange: track },
    el('h3', {}, '记录一条回答'),
    field('用户问题', question, '保留提问原文，方便对照不同来源的回答。'),
    el('div', { class: 'grid' },
      field('回答来源', source, '填写平台或产品名称，可附版本。'),
      field('记录日期', date),
      field('是否提及「' + s.brand.name + '」', mentioned)),
    field('引用备注（选填）', note, '可粘贴回答摘录、引用标题或原文链接，供后续核对。'),
    el('div', { class: 'row' },
      el('button', { type: 'submit', class: 'primary' }, '保存记录'),
      btn('清空表单', () => {
        if (dirty()) s.confirm('清空尚未保存的回答记录？', () => {
          clearForm()
          question.focus()
        })
      })))
  const linked = record => s.docs.filter(doc => doc.signalId === record.id)
  function remove(record) {
    if (!s.live() || linked(record).length) return
    if (dirty()) {
      s.notify('请先保存或清空正在填写的记录，再删除。', 'error')
      return
    }
    s.confirm('删除 ' + record.date + ' 来自「' + record.source + '」的记录「' + record.question + '」？删除后无法恢复。', () => {
      if (!s.live() || dirty() || linked(record).length) return
      const signals = s.db.signals.filter(item => item.brandId !== brandId || item.id !== record.id)
      if (s.commit({ ...s.db, signals }, '已删除回答记录')) {
        refreshRecords()
      }
    })
  }
  function composeFrom(record) {
    if (!s.live()) return
    s.go('compose', {
      format: s.cfg.formats[0].id, signalId: record.id,
      title: record.question.replace(/\s+/g, ' '), text: ''
    })
  }
  function card(record) {
    const docs = linked(record)
    const selected = s.params.signalId === record.id
    return el('article', { class: selected ? 'card stack signal-focus' : 'card stack', tabindex: selected ? '-1' : null },
      el('div', { class: 'row' },
        el('time', { class: 'muted', datetime: record.date }, record.date),
        el('strong', {}, record.source),
        el('span', { class: 'pill' }, record.mentioned ? '已提及' : '未提及')),
      el('h4', { class: 'evidence' }, record.question),
      record.note ? el('div', { class: 'evidence' }, '引用备注\n' + record.note)
        : el('span', { class: 'muted' }, '无引用备注'),
      docs.length > 0 && el('div', { class: 'row' }, docs.map(d =>
        btn('查看稿件 · ' + s.fmt(d.format).label + ' · ' + d.title, () => s.go('library', { docId: d.id })))),
      docs.length > 0 && el('small', {}, '有 ' + docs.length + ' 篇稿件引用此记录。删除前请在各稿件详情解除引用。'),
      el('div', { class: 'row' },
        btn('带入创作', () => composeFrom(record)),
        !docs.length && btn('删除记录', () => remove(record), 'danger')))
  }
  const search = el('input', { type: 'search', onInput: render })
  const origin = el('select', { 'aria-label': '来源筛选', onChange: render })
  const bound = () => el('input', { type: 'date', min: '0001-01-01', max: '9999-12-31',
    onInput: render, onChange: render })
  const start = bound(), end = bound()
  const comparison = el('div', { class: 'week-comparison', 'aria-live': 'polite' })
  const summary = el('section', { class: 'stack', role: 'status', 'aria-label': '提及统计' })
  const list = el('div', { class: 'stack', tabindex: '-1' })
  const output = el('textarea', { readonly: true, rows: 10, 'aria-label': '提及复盘摘要' })
  const review = el('details', { class: 'signal-review' },
    el('summary', {}, '本地复盘摘要'),
    el('div', { class: 'stack' },
      el('div', { class: 'toolbar' },
        el('small', {}, '随筛选更新。选中文字后手动复制，不含问题和备注原文。'),
        btn('全选摘要', () => { output.focus(); output.select() })),
      output))
  let records
  function refreshRecords() {
    records = s.signals.filter(item => item.brandId === brandId).sort((a, b) => b.date.localeCompare(a.date))
    const chosen = origin.value
    const names = new Set(records.map(r => r.source))
    if (chosen) names.add(chosen)
    origin.replaceChildren(el('option', { value: '' }, '全部来源'),
      ...Array.from(names).sort().map(name => el('option', { value: name }, name)))
    origin.value = chosen
    render()
  }
  function clearFilters() {
    for (const input of [search, origin, start, end]) input.value = ''
    refreshRecords()
  }
  function matches(item) {
    const query = search.value.trim().toLowerCase()
    return (!origin.value || item.source === origin.value)
      && (!start.value || item.date >= start.value) && (!end.value || item.date <= end.value)
      && (item.question.toLowerCase().includes(query) || item.source.toLowerCase().includes(query))
  }
  const stats = rows => ({ hits: rows.filter(r => r.mentioned).length, total: rows.length })
  const percent = stat => Number((100 * stat.hits / stat.total).toFixed(2)) + '%'
  function difference(last, current) {
    if (!last.total || !current.total) return '样本不足'
    // Subtract the exact fractions, not two rounded percentages.
    const points = 100 * (current.hits * last.total - last.hits * current.total) / (last.total * current.total)
    if (points && Math.abs(points) < .01) return (points > 0 ? '上升' : '下降') + '不足 0.01 个百分点'
    return (points > 0 ? '+' : '') + Number(points.toFixed(2)) + ' 个百分点'
  }
  function render() {
    const invalid = !start.validity.valid || !end.validity.valid
    if (invalid || (start.value && end.value && start.value > end.value)) {
      comparison.replaceChildren()
      summary.replaceChildren(el('span', { role: 'alert' }, invalid
        ? '请填写有效日期，或清除筛选。' : '开始日期不能晚于结束日期。'))
      review.hidden = true
      output.value = ''
      list.replaceChildren()
      return
    }
    const rows = records.filter(matches)
    const all = stats(rows)
    // The anchor is a local calendar label. UTC arithmetic only moves between labels, even over DST.
    const anchor = new Date(today)
    const monday = anchor.getUTCDate() - (anchor.getUTCDay() + 6) % 7
    function day(offset) {
      const d = new Date(anchor)
      d.setUTCDate(monday + offset)
      return d.toISOString().slice(0, 10)
    }
    function week(offset) {
      const from = day(offset), to = day(offset + 6)
      return { from, to, ...stats(rows.filter(r => r.date >= from && r.date <= to && r.date <= today)) }
    }
    const last = week(-7), current = week(0)
    const bySource = new Map()
    for (const row of rows) {
      if (!bySource.has(row.source)) bySource.set(row.source, [])
      bySource.get(row.source).push(row)
    }
    const rate = item => item.hits + ' / ' + item.total + '（' + (item.total ? percent(item) : '样本不足') + '）'
    const weekly = item => item.from + ' 至 ' + item.to + ' · ' + rate(item)
    const line = name => name.replace(/\s+/g, ' ')
    review.hidden = false
    output.value = [
      line(s.brand.name) + ' · 提及复盘（手工记录）',
      '来源：' + (line(origin.value) || '全部来源') + ' · 日期：' + (start.value || '不限') + ' 至 ' +
        (end.value || '不限') + (search.value.trim() ? ' · 已应用关键词筛选' : ''),
      '提及 / 回答总数：' + rate(all),
      '自然周（周一至周日，本周截至 ' + today + '）',
      '上周 ' + weekly(last), '本周 ' + weekly(current),
      '本周较上周 ' + difference(last, current),
      ...Array.from(bySource, ([name, items]) => '来源「' + line(name) + '」：' + rate(stats(items))),
      '证据核对：' + rows.filter(r => r.note?.trim()).length + ' 条有引用备注。' +
        (rows.length ? '请对照记录中的问题和原回答核实提及。' : '当前无记录，请调整筛选或补充回答。')
    ].join('\n')
    function period(label, item) {
      return el('section', { class: 'week-rate', 'aria-label': label + '提及率' },
        el('strong', {}, label), el('small', {}, item.from + ' 至 ' + item.to),
        el('div', { class: 'row' }, el('strong', { class: 'stat' }, item.total ? percent(item) : '样本不足'),
          item.total > 0 && el('span', {}, item.hits + ' / ' + item.total)))
    }
    const sample = (label, item) => el('span', {}, label + ' ' +
      (item.total ? item.hits + ' / ' + item.total : '无样本'))
    comparison.replaceChildren(
      el('strong', { class: 'week-delta' }, '本周较上周 ' + difference(last, current)),
      el('span', {}, '手录提及率（提及数 / 回答总数）'),
      el('div', { class: 'week-samples' }, sample('本周', current), sample('上周', last)))
    summary.replaceChildren(
      el('h3', {}, '自然周提及率'),
      el('div', { class: 'week-rates' }, period('上周', last), period('本周', current)),
      el('p', { class: 'muted' }, '按设备本地日期，周一至周日，本周截至今天。仅统计当前' + s.cfg.entity +
        '筛选后的手工记录，含起止两天。提及率 = 已提及次数 / 回答总数，每条回答计一次，不自动监测排名。'),
      all.total ? el('div', { class: 'toolbar' },
        el('strong', {}, '筛选汇总 · 提及率 ' + percent(all) + '（' + all.hits + ' / ' + all.total + '）· 未提及 ' + (all.total - all.hits)),
        btn('查看记录（' + all.total + '）', () => { list.focus({ preventScroll: true }); list.scrollIntoView({ block: 'start' }) })) :
        el('p', {}, records.length ? '没有匹配的回答，请调整筛选条件。' : '还没有回答记录，请先填写实际观察到的回答。'))
    list.replaceChildren(...rows.map(card))
  }
  refreshRecords()
  s.main.append(el('div', { class: 'stack' },
    el('header', { class: 'toolbar' },
      el('h2', {}, s.brand.name + ' · GEO 问题与引用证据'),
      btn('添加回答', () => question.focus(), 'primary')),
    el('section', { class: 'panel stack' },
      el('div', { class: 'toolbar' }, el('h3', {}, '回答记录与提及统计'), btn('清除筛选', clearFilters)),
      comparison,
      el('div', { class: 'signal-filters' },
        field('按问题或回答来源检索', search), field('来源筛选', origin),
        field('开始日期', start), field('结束日期', end)),
      summary, review),
    form, list))
  if (s.params.signalId) requestAnimationFrame(() => {
    if (!s.live()) return
    const target = s.main.querySelector('.signal-focus')
    if (!target) return
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'center' })
  })
  const timer = setInterval(() => {
    const next = s.today()
    if (today === next) return
    if (!dirty()) date.value = next
    today = next
    date.max = today
    render()
  }, 15000)
  s.onLeave(() => clearInterval(timer))
}
