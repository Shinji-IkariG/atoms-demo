function insights(s) {
  if (!s.cfg.insights || !s.brand) return
  const { el, field, btn } = s
  const brandId = s.brand.id
  const today = s.today()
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
    if (s.commit({ ...s.db, signals: [record, ...s.db.signals] }, '已保存回答记录')) {
      s.markDirty(false)
      s.refresh()
    }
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
          form.reset()
          date.value = today
          track()
          question.focus()
        })
      })))
  function remove(record) {
    if (dirty()) {
      s.notify('请先保存或清空正在填写的记录，再删除。', 'error')
      return
    }
    s.confirm('删除 ' + record.date + ' 来自「' + record.source + '」的记录「' + record.question + '」？删除后无法恢复。', () => {
      if (!s.live() || dirty()) return
      const signals = s.db.signals.filter(item => item.brandId !== brandId || item.id !== record.id)
      if (s.commit({ ...s.db, signals }, '已删除回答记录')) {
        s.markDirty(false)
        s.refresh()
      }
    })
  }
  function composeFrom(record) {
    if (!s.live()) return
    const brief = [
      record.question,
      '回答来源：' + record.source + '（' + record.date + '）',
      '手工记录：' + (record.mentioned ? '已提及' : '未提及') + s.brand.name,
      record.note && '引用备注（待核对）：' + record.note
    ].filter(Boolean).join('\n')
    s.go('compose', {
      format: s.cfg.formats[0].id, brief, signalId:record.id,
      title: record.question.replace(/\s+/g, ' '), text: ''
    })
  }
  function card(record) {
    return el('article', { class: 'card stack' },
      el('div', { class: 'row' },
        el('time', { class: 'muted', datetime: record.date }, record.date),
        el('strong', {}, record.source),
        el('span', { class: 'pill' }, record.mentioned ? '已提及' : '未提及')),
      el('h4', { class: 'evidence' }, record.question),
      record.note ? el('div', { class: 'evidence' }, '引用备注\n' + record.note)
        : el('span', { class: 'muted' }, '无引用备注'),
      el('div', { class: 'row' },
        btn('带入创作', () => composeFrom(record)),
        btn('删除记录', () => remove(record), 'danger')))
  }
  const search = el('input', { type: 'search', onInput: render })
  const summary = el('div', { class: 'grid', role: 'status' })
  const list = el('div', { class: 'stack' })
  const records = s.signals.filter(item => item.brandId === brandId).sort((a, b) => b.date.localeCompare(a.date))
  function metric(label, value) {
    return el('div', { class: 'card stack' },
      el('span', { class: 'muted' }, label), el('strong', { class: 'stat' }, value))
  }
  function render() {
    const query = search.value.trim().toLowerCase()
    const rows = records.filter(item => item.question.toLowerCase().includes(query)
      || item.source.toLowerCase().includes(query))
    const total = rows.length
    const count = rows.filter(item => item.mentioned).length
    summary.replaceChildren(
      metric('回答记录', total),
      metric('未提及', total - count),
      metric('提及率（已提及 / 全部回答）', total
        ? (count * 100 / total).toFixed(1) + '%（' + count + ' / ' + total + '）' : '—'))
    list.replaceChildren(...rows.map(card))
    if (!total) list.append(query
      ? s.empty('没有匹配的回答', '请更换问题或来源关键词。', btn('清除检索', () => {
        search.value = ''
        render()
        search.focus()
      }))
      : s.empty('还没有回答记录', '拿到实际回答后，先记下问题、来源和提及情况。'))
  }
  render()
  s.main.append(el('div', { class: 'stack' },
    el('header', {},
      el('h2', {}, s.brand.name + ' · GEO 问题与引用证据'),
      el('p', { class: 'muted' }, '仅整理手工记录的回答，不自动监控，也不评估排名。')),
    form,
    el('section', { class: 'panel stack' },
      el('h3', {}, '回答记录与提及统计'),
      field('按问题或回答来源检索', search),
      summary,
      el('p', { class: 'muted' }, '仅统计当前' + s.cfg.entity + '符合检索条件的回答。每条记录计一次，同一问题可重复计入。提及率按回答是否提及计算，与是否填写引用备注无关。'),
      list)))
}
