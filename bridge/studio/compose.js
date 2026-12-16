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
  const key = JSON.stringify([brand.id, doc ? [doc.id, doc.updated] :
    [seed.format, seed.title, seed.brief, seed.text, seed.signalId, seed.topicId, params.parentId]])
  // Session memory only. Never put unfinished work in the saved library.
  const drafts = compose.drafts || (compose.drafts = new Map())
  const restored = drafts.get(key)
  const data = restored || {
    format: initial.id, title: seed.title || '', text: seed.text || '',
    topic: '', need: seed.brief || '', channel: '', details: {}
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
        if (i < 3) data[names[i]] = value
        else details()[label] = value
      }
    }
  }
  const reference = el('input', { type: 'checkbox' })
  const includeBody = el('input', { type: 'checkbox', checked: true })
  const profile = [['名称', brand.name], ['受众', brand.audience],
    ['已知资料', brand.facts], ['语言风格', brand.voice]]
    .filter(pair => pair[1]).map(pair => pair.join('：')).join('\n')
  function source() {
    return ['内容形式：' + format.label, data.title && '标题：' + data.title,
      brief(), reference.checked && cfg.entity + '资料\n' + profile,
      includeBody.checked && data.text && '现有正文\n' + data.text].filter(Boolean).join('\n\n')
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
    material.textContent = text
    summary.textContent = cfg.ai ? '核对生成素材 · ' + text.length + ' / 4000' : '查看创作简报'
    if (render) {
      count.textContent = Array.from(data.text.replace(/\s/g, '')).length + ' 字'
      preview.replaceChildren(s.media(format.id, data.title, data.text))
    }
  }
  function changed(render) {
    revision++
    drafts.set(key, data)
    s.markDirty(true)
    update(render)
  }
  for (const option of [reference, includeBody]) option.addEventListener('change', () => {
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
      // The source draft stays in session memory even if the new copy fails to save.
      s.markDirty(false)
      s.go('compose', {
        parentId: doc.id, format: next.id, title: data.title,
        brief: drafts.has(key) ? brief() : doc.brief, text: data.text
      })
    }
    if (drafts.has(key)) {
      s.confirm('将尚未保存的标题、要求和正文带入「' + next.label +
        '」新稿？原稿不变。本次未保存的修改仍可在原稿编辑页找回。', openCopy)
    } else openCopy()
  }
  function drawFormat() {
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
        s.markDirty(yes || !!parent || drafts.has(key))
        for (const button of formats.children) button.disabled = yes
      },
      accept(text) {
        if (!s.live() || format !== current) return false
        data.text = body.value = text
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
      format: format.id, title: data.title.trim(), brief: brief(),
      text: data.text, status, updated: Date.now() }
    const docs = doc ? s.db.docs.map(d => d.id === doc.id && d.brandId === brand.id
      ? record : d) : [record, ...s.db.docs]
    if (s.commit({ ...s.db, docs }, status === 'draft' ? '草稿已保存' : '已审定入库')) {
      revision++
      drafts.delete(key)
      s.markDirty(false)
      s.go('library', { docId: record.id })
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
        suggested('topic', labels[0], cfg.topics), field(labels[1], need),
        suggested('channel', labels[2], cfg.channels), special,
        cfg.ai && field('本次生成引用' + cfg.entity + '资料', reference, '勾选后可在生成素材中核对，重开需重新选择。'),
        cfg.ai && field('本次生成附带正文', includeBody, '素材超过 4000 字符时可取消勾选，保留正文。更改后请重新核对发送内容。'),
        el('details', {}, summary, material), assistant),
      el('section', { class: 'panel stack' },
        el('div', { class: 'row' }, el('strong', {}, '稿件编辑'), count),
        field('正文', body),
        el('div', { class: 'row' },
          btn(doc?.status === 'approved' ? '改存为草稿' : '保存草稿', () => save('draft'), 'secondary', {id:'save-draft'}),
          btn('审定入库', () => save('approved'), 'primary')),
        el('strong', {}, '实时预览'), preview)))
}
