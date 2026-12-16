function compose(s) {
  const { cfg, brand, params, el, btn, field } = s
  const doc = s.docs.find(d => d.id === params.docId)
  const parent = !doc && params.parentId && s.docs.find(d => d.id === params.parentId)
  if ((params.docId && !doc) || (params.parentId && !parent)) {
    s.main.append(s.empty('找不到这份稿件', '请检查当前所属' + cfg.entity,
      btn('返回内容库', () => s.go('library'))))
    return
  }
  if (doc && !cfg.formats.some(f => f.id === doc.format)) {
    s.main.append(el('section', { class: 'panel stack' },
      el('div', { class: 'notice' }, '原格式已停用，稿件只读。选择新格式另存不会修改原稿。'),
      field('稿件标题', el('input', { readonly: true, value: doc.title })),
      field('创作要求', el('textarea', { readonly: true, rows: 4, value: doc.brief })),
      field('正文', el('textarea', { readonly: true, rows: 13, value: doc.text })),
      el('div', { class: 'row' },
        btn('返回内容库', () => s.go('library', { docId: doc.id })),
        cfg.formats.map(f => btn('另存为' + f.label, () => s.go('compose', {
          format: f.id, parentId: doc.id
        }))))))
    return
  }
  const origin = params.calendarReturn
  const calendarReturn = cfg.calendar && doc && origin?.brandId === brand.id && s.tasks.some(t =>
    t.id === origin.highlight && t.docId === doc.id && t.at.slice(0, 10) === origin.date)
    ? origin : undefined
  if (calendarReturn) s.main.append(btn('返回日历', () => s.go('calendar', calendarReturn)))
  const specs = {
    article: [
      ['核心论点', '读完后希望读者理解什么'],
      ['段落提纲', '每行一段，写明小标题、论据或待核实处', 4],
      ['结尾引导', '希望读者采取的下一步']
    ],
    graphic: [
      ['封面主张', '首图要传达的一个重点'],
      ['图文页规划', '每行一页，按顺序写画面、页标题与配文', 5],
      ['视觉基调', '构图、配色与文字层级']
    ],
    script: [
      ['角色与场景', '人物关系、地点与冲突'],
      ['分场与对白', '每行一场，写动作、台词和情绪转折', 5],
      ['收尾设计', '最后一句话或悬念']
    ],
    video: [
      ['时长与画幅', '目标秒数、横竖屏'],
      ['开场钩子', '前三秒用什么吸引观众'],
      ['分镜表', '每行一镜，写时间段、景别、画面、旁白与字幕', 5]
    ],
    campaign: [
      ['活动目标', '衡量方式与目标人群'],
      ['渠道节奏', '每行一个阶段，写时间、渠道、触点与内容', 4],
      ['参与机制', '参与步骤、权益与限制条件', 2]
    ],
    social: [
      ['发布场景', '读者在什么情境下看到这条内容'],
      ['首句与重点', '开场一句、核心信息与话题标签', 3],
      ['互动设计', '提问或评论引导']
    ]
  }
  // All derivation paths use the immediate source in the current workspace.
  const seed = doc || (parent ? { ...parent, ...params } : params)
  const initial = cfg.formats.find(f=>f.id===seed.format) || cfg.formats[0]
  // Only an explicitly confirmed derivation promises a recoverable source.
  // Consume it once. An ordinary discard must never resurrect an abandoned draft.
  const pendingSources = compose.pendingSources || (compose.pendingSources = new Map())
  const key = doc && JSON.stringify([brand.id, doc.id, doc.updated])
  const restored = doc && pendingSources.get(key)
  if (restored) pendingSources.delete(key)
  let edited = !!restored
  const signal = s.signal(seed.signalId)
  const privateDraft = !!seed.signalId || seed.privateDraft === true
  const channel = doc || parent ? s.targetChannel(seed) : ''
  const prior = seed.brief || ''
  const data = restored || {
    format: initial.id, title: seed.title || '', text: seed.text || '',
    topic: '', channel, details: {},
    need: parent && channel ? prior.split('\n').filter(line => line !== '目标渠道：' + channel).join('\n') : prior
  }
  let format = s.fmt(data.format)
  let revision = 0
  let busy = false
  const labels = ['选题方向', '创作需求', '目标渠道']
  const names = ['topic', 'need', 'channel']
  function keys() {
    return labels.concat(specs[format.id].map(row => row[0]))
  }
  function details() {
    return data.details[format.id] || (data.details[format.id] = {})
  }
  // Indent continuation lines so even pasted field labels round-trip.
  function brief() {
    return keys().map((label, i) => {
      const value = i < 3 ? data[names[i]] : details()[label]
      return value ? label + '：' + value.replaceAll('\n', '\n  ') : ''
    }).filter(Boolean).join('\n')
  }
  if (doc && !restored && doc.brief) {
    const parts = doc.brief.split(/\n(?!  )/)
    const fields = keys()
    if (parts.every(line => fields.some(label => line.startsWith(label + '：')))) {
      data.need = ''
      for (const line of parts) {
        const index = line.indexOf('：')
        const label = line.slice(0, index)
        const value = line.slice(index + 1).replaceAll('\n  ', '\n')
        const i = fields.indexOf(label)
        if (label === '目标渠道') continue
        if (i < 3) data[names[i]] = value
        else details()[label] = value
      }
    }
  }
  const reference = el('input', { type: 'checkbox' })
  // Legacy drafts may already contain quoted text in any of these fields.
  const includeRecord = el('input', { type: 'checkbox' })
  const includeDraft = el('input', { type: 'checkbox', checked: !cfg.ai || !privateDraft })
  const includeBody = el('input', { type: 'checkbox', checked: !cfg.ai || !privateDraft })
  const profile = [['名称', brand.name], ['受众', brand.audience],
    ['已知资料', brand.facts], ['语言风格', brand.voice]]
    .filter(pair => pair[1]).map(pair => pair.join('：')).join('\n')
  function source() {
    const pieces = [includeDraft.checked && data.title && '标题：' + data.title,
      includeDraft.checked && brief(), reference.checked && cfg.entity + '资料\n' + profile,
      includeRecord.checked && signal && s.signalText(signal),
      includeBody.checked && data.text && '现有正文\n' + data.text].filter(Boolean)
    if (privateDraft && !pieces.length) return ''
    return ['内容形式：' + format.label, ...pieces].join('\n\n')
  }

  const preview = el('div')
  const material = el('div', { class: 'material' })
  const count = el('span', { class: 'pill' })
  const summary = el('summary')
  const special = el('div', { class: 'stack' })
  const assistant = el('div')
  const formats = el('div', { class: 'row' })
  function update(render = false) {
    const text = source()
    material.textContent = text || '请先选择要使用的素材。'
    summary.textContent = cfg.ai ? '核对生成素材 · ' + text.length + ' / 4000' : '查看创作简报'
    if (render) {
      count.textContent = Array.from(data.text.replace(/\s/g, '')).length + ' 字'
      preview.replaceChildren(s.media(format.id, data.title, data.text))
    }
  }
  function changed(render) {
    revision++
    edited = true
    s.markDirty(true)
    update(render)
  }
  for (const option of [reference, includeBody, includeRecord, includeDraft]) option.addEventListener('change', () => {
    revision++
    update()
  })
  function control(obj, name, placeholder, rows) {
    return el(rows ? 'textarea' : 'input', {
      placeholder, value: obj[name] || '', ...(rows ? { rows } : {}),
      onInput(e) {
        obj[name] = e.target.value
        changed(name === 'text' || name === 'title')
      }
    })
  }
  const body = control(data, 'text', '直接撰写或粘贴正文，预览会同步更新', 13)
  // These controls are another way to edit the same text, never a second saved model.
  const shots = el('section', { class: 'stack', 'aria-label': '逐镜编辑' })
  const undos = []
  const shotLine = /^\s*镜头\s*([1-9]\d{0,7})\s*[｜|]\s*([1-9]\d{0,2})\s*秒\s*[｜|]\s*画面\s*[:：]([^｜|\r\n]*)[｜|]\s*口播\s*[:：]([^｜|\r\n]*)\r?$/
  function drawShots(selected = 0) {
    shots.hidden = !['script', 'video'].includes(format.id)
    if (shots.hidden) return shots.replaceChildren()
    const text = data.text
    let mixed = false
    const lines = text.split('\n')
    const rows = []
    const numbered = new Set()
    let next = 1
    for (const [i, line] of lines.entries()) {
      const number = line.match(/^\s*镜头\s*(\d{1,8})\b/)
      if (number) {
        const id = Number(number[1])
        numbered.add(id)
        if (id < 99999999) next = Math.max(next, id + 1)
      }
      const match = line.match(shotLine)
      if (match && Number(match[2]) <= 600) {
        rows.push({ i, n: Number(match[1]), seconds: match[2], picture: match[3], speech: match[4] })
      } else if (line.trim()) mixed = true
    }
    if (numbered.has(next)) {
      next = 1
      while (numbered.has(next)) next++
    }
    const picker = el('select', { 'aria-label': '选择镜头' }, rows.map((r, i) => {
      const chars = Array.from(r.picture.trim() || r.speech.trim())
      const cue = chars.slice(0, 16).join('') + (chars.length > 16 ? '…' : '')
      return el('option', { value: i }, '镜头 ' + r.n + ' · ' + r.seconds + ' 秒 · ' + cue)
    }))
    picker.selectedIndex = Math.min(rows.length - 1, selected)
    const current = () => rows[picker.selectedIndex]
    const add = btn('新增镜头', () => edit(), 'primary')
    const valid = () => s.live() && add.isConnected && text === data.text
    function change(value, index, remember = true) {
      if (!valid() || value === text) return
      if (remember) {
        undos.push({ text, index: picker.selectedIndex })
        if (undos.length > 10) undos.shift()
      }
      data.text = body.value = value
      changed(true)
      drawShots(Math.max(0, index))
    }
    function edit(row) {
      const n = row ? row.n : next
      const box = el('dialog', { 'aria-labelledby': 'shot-heading' })
      const picture = el('textarea', { rows: 2, value: row?.picture || '', placeholder: '画面中的人物、动作或景别' })
      const speech = el('textarea', { rows: 2, value: row?.speech || '', placeholder: '旁白或台词，静音镜头可留空' })
      const seconds = el('input', { inputmode: 'numeric', value: row?.seconds || '4' })
      const fields = [picture, speech, seconds]
      const old = fields.map(input => input.value)
      const tip = '每镜 1 至 600 秒，写入后请保存稿件。'
      const note = el('small', { role: 'alert' }, tip)
      function problem(input, message) {
        note.textContent = message
        note.className = 'danger'
        input.focus()
      }
      function close() {
        box.close()
        s.markDirty(busy || !!parent || edited)
      }
      function cancel() {
        if (fields.some((input, i) => input.value !== old[i])) s.confirm('放弃尚未写入正文的镜头修改？', close)
        else close()
      }
      function apply() {
        const duration = seconds.value.trim()
        if (!/^[1-9]\d{0,2}$/.test(duration) || Number(duration) > 600) {
          return problem(seconds, '时长须为 1 至 600 的整数秒。')
        }
        if (!picture.value.trim() && !speech.value.trim()) {
          return problem(picture, '请至少填写画面或口播中的一项。')
        }
        for (const input of [picture, speech]) {
          if (/[｜|\r\n\u2028\u2029]/.test(input.value)) {
            return problem(input, '每镜一行，请移除换行与竖线。')
          }
        }
        const line = '镜头 ' + n + '｜' + duration + '秒｜画面：' + picture.value + '｜口播：' + speech.value
        close()
        if (row) {
          lines[row.i] = line + (lines[row.i].endsWith('\r') ? '\r' : '')
          change(lines.join('\n'), picker.selectedIndex)
        } else {
          change(text + (text && !text.endsWith('\n') ? '\n' : '') + line, rows.length)
        }
      }
      box.append(el('div', { class: 'list' },
        el('h2', { id: 'shot-heading' }, (row ? '编辑' : '新增') + '镜头 ' + n),
        el('label', {}, '画面', picture), el('label', {}, '口播', speech),
        el('label', {}, '时长（秒）', seconds), note,
        el('div', { class: 'row' }, btn('取消', cancel), btn('写入正文', apply, 'primary'))))
      box.addEventListener('input', () => {
        if (note.className) {
          note.className = ''
          note.textContent = tip
        }
        s.markDirty(true)
      })
      box.addEventListener('cancel', event => { event.preventDefault(); cancel() })
      box.addEventListener('close', () => box.remove(), { once: true })
      s.main.append(box)
      box.showModal()
    }
    function remove() {
      const row = current()
      const index = picker.selectedIndex
      const sequential = lines.length === rows.length && rows.every((r, i) => r.n === i + 1)
      s.confirm('从正文删除镜头 ' + row.n + '？' + (sequential && index < rows.length - 1 ? '后续镜头将重新编号。' : ''), () => {
        if (!valid()) return
        lines.splice(row.i, 1)
        if (sequential) for (let i = index; i < lines.length; i++) {
          lines[i] = lines[i].replace(/^(\s*镜头\s*)\d+/, (_, prefix) => prefix + (i + 1))
        }
        change(lines.join('\n'), index)
      })
    }
    const undo = undos.length > 0 && btn('撤销镜头改动', () => {
      const last = undos.pop()
      change(last.text, last.index, false)
    })
    shots.replaceChildren(
      el('div', { class: 'toolbar' }, el('strong', {}, '逐镜编辑'), add),
      rows.length > 0 && picker,
      (rows.length > 0 || undo) && el('div', { class: 'row' },
        rows.length > 0 && btn('编辑镜头', () => edit(current())),
        rows.length > 0 && btn('删除镜头', remove, 'danger'), undo),
      el('small', {}, mixed ? '手写段落保持原样，新镜头追加到末尾。'
        : undo ? '直接改正文、采纳新稿或离开编辑会清空撤销记录。' : '一行一镜，也可直接编辑正文。'))
  }
  function resetShots() {
    undos.length = 0
    drawShots()
  }
  body.addEventListener('input', resetShots)
  const title = control(data, 'title', '为稿件取一个便于检索的标题')
  title.id = 'document-title'
  const need = control(data, 'need', '写明受众、目的、必提信息和表达禁区', 3)
  function suggested(name, label, options) {
    const input = control(data, name, '自由填写或选择下方建议')
    return el('div', { class: 'stack' }, field(label, input),
      options.length && el('div', { class: 'row' }, options.map(item =>
        btn(item, () => {
          data[name] = input.value = item
          changed()
        }))) || null)
  }
  function derive(next) {
    const stamp = revision
    function openCopy() {
      if (!s.live() || busy || stamp !== revision) return
      if (edited) pendingSources.set(key, data)
      s.markDirty(false)
      s.go('compose', {
        parentId: doc.id, format: next.id, title: data.title,
        brief: edited ? brief() : doc.brief, text: data.text, channel: data.channel
      })
    }
    if (edited) {
      s.confirm('将尚未保存的标题、要求和正文带入「' + next.label +
        '」新稿？原稿不变。本次未保存的修改仍可在原稿编辑页找回。', openCopy)
    } else openCopy()
  }
  function drawFormat() {
    resetShots()
    body.rows = shots.hidden ? 13 : 7
    formats.replaceChildren(...cfg.formats.map(f => btn(f.label, () => {
      if (busy || format.id === f.id) return
      if (doc) return derive(f)
      format = f
      data.format = f.id
      drawFormat()
      changed(true)
    }, f.id === format.id ? 'primary' : 'secondary',
    { 'aria-pressed': String(f.id === format.id) })))
    special.replaceChildren(el('strong', {}, format.label + '要求'),
      el('div', { class: 'muted' }, format.hint),
      ...specs[format.id].map(([label, hint, rows]) =>
        field(label, control(details(), label, hint, rows))))
    const current = format
    assistant.replaceChildren(s.assist({
      format, source, revision: () => revision,
      busy(yes) {
        busy = yes
        s.markDirty(yes || !!parent || edited)
        for (const button of formats.children) button.disabled = yes
      },
      accept(text) {
        if (!s.live() || format !== current) return false
        data.text = body.value = text
        resetShots()
        changed(true)
        return true
      }
    }))
  }
  function save(status) {
    if (!s.live()) return
    if (busy) return s.notify('请等待生成结束，并采纳或放弃候选稿后再保存。', 'error')
    if (!data.title.trim()) {
      title.focus()
      return s.notify('请先填写稿件标题', 'error')
    }
    if (status === 'approved' && !data.text.trim()) {
      body.focus()
      return s.notify('请填写正文后再审定', 'error')
    }
    const record = { ...doc, id: doc ? doc.id : s.uid(), brandId: brand.id,
      ...(parent ? {parentId:parent.id} : {}),
      ...(!doc && s.db.topics.some(t=>t.id===seed.topicId && t.brandId===brand.id) ? {topicId:seed.topicId} : {}),
      ...(!doc && s.signals.some(t=>t.id===seed.signalId) ? {signalId:seed.signalId} : {}),
      ...(privateDraft ? { privateDraft: true } : {}),
      format: format.id, title: data.title.trim(), brief: brief(), channel: data.channel.trim(),
      text: data.text, status, updated: Date.now() }
    const docs = doc ? s.db.docs.map(d => d.id === doc.id && d.brandId === brand.id
      ? record : d) : [record, ...s.db.docs]
    if (s.commit({ ...s.db, docs }, status === 'draft' ? '本页已更新草稿，保存结果请看页面提示' : '已审定入库')) {
      revision++
      s.markDirty(false)
      s.go('library', { docId: record.id, calendarReturn })
    }
  }
  drawFormat()
  update(true)
  if (restored || parent) s.markDirty(true)
  s.main.append(
    el('section', { class: 'panel stack' },
      el('div', { class: 'eyebrow' }, brand.name, doc ? ' · 编辑稿件' : parent ? ' · 衍生新稿' : ' · 新建稿件'),
      doc && cfg.formats.length > 1 && el('small', { class: 'muted' },
        '选择其他格式会带入当前内容另写新稿，原稿' + (cfg.calendar ? '和已有排期' : '') + '不变。'),
      parent && el('div', { class: 'notice' }, '源自《' + parent.title + '》。保存草稿或审定后将新增一篇关联稿件，原稿不变。'),
      !!restored && el('div', { class: 'notice' }, '已恢复本次会话的未保存修改。'),
      formats, field('稿件标题', title)),
    el('div', { class: 'compose-grid' },
      el('section', { class: 'panel stack' },
        signal && el('details', { class: 'card' }, el('summary', {}, '参考回答 · ' + signal.source),
          el('pre', {}, s.signalText(signal))),
        suggested('topic', labels[0], cfg.topics), field(labels[1], need),
        suggested('channel', labels[2], cfg.channels), special,
        cfg.ai && el('div', { class: 'source-options', role: 'group', 'aria-label': '生成素材' },
          signal && field('本次生成引用原始回答', includeRecord),
          privateDraft && field('本次生成附带标题和要求', includeDraft),
          field('本次生成引用' + cfg.entity + '资料', reference),
          field('本次生成附带正文', includeBody),
          el('small', {}, privateDraft ? '稿件可能含引用内容。请逐项选择，重开后需重新勾选。'
            : '重开后需重新选择' + cfg.entity + '资料。超过 4000 字符时可取消附带正文。')),
        el('details', {}, summary, material), assistant),
      el('section', { class: 'panel stack' },
        el('div', { class: 'row' }, el('strong', {}, '稿件编辑'), count),
        shots, field('正文', body),
        el('div', { class: 'row' },
          btn(doc?.status === 'approved' ? '改存为草稿' : '保存草稿', () => save('draft'), 'secondary', {id:'save-draft'}),
          btn('审定入库', () => save('approved'), 'primary')),
        el('strong', {}, '实时预览'), preview)))
}
