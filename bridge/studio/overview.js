function overview(s) {
  const { el, btn, cfg, brand } = s
  const row = (...items) => el('div', { class: 'row' }, items)
  const note = text => el('span', { class: 'muted' }, text)
  const panel = (...items) => el('section', { class: 'panel stack' }, items)
  const heading = (text, action) => el('div', { class: 'toolbar' }, el('h3', {}, text), action)
  const create = btn('新建' + cfg.entity, () => s.go('brands', { create: true }),
    brand ? 'secondary' : 'primary', { id: 'start-brand' })

  // A small paper folder, tinted by the workspace palette. No external assets.
  function folder() {
    const make = (name, attrs) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', name)
      for (const [key,value] of Object.entries(attrs)) node.setAttribute(key, value)
      return node
    }
    const svg = make('svg', { class:'ov-art', viewBox:'0 0 288 210', 'aria-hidden':'true' })
    const path = (d,fill='currentColor',attrs={}) => svg.append(make('path',{d,fill,...attrs}))
    svg.append(make('circle',{cx:147,cy:105,r:97,fill:'currentColor',opacity:'.05'}))
    svg.append(make('ellipse',{cx:147,cy:188,rx:98,ry:6,fill:'currentColor',opacity:'.08'}))
    path('M48 76Q47 67 56 67H105L120 78H227Q235 78 234 86L220 184H63Z')
    path('M77 44H189V157H77Z','#fff',{transform:'rotate(-13 133 100)'})
    path('M78 45H190V157H78Z','currentColor',{opacity:'.14',transform:'rotate(-13 133 100)'})
    path('M104 22H215V143H104Z','#fff',{transform:'rotate(8 160 83)'})
    path('M125 34L196 44V49L124 39ZM123 46L168 52V55L123 49Z')
    path('M122 58L197 69L192 105L117 94Z','currentColor',{opacity:'.13'})
    path('M117 94L145 76L157 88L176 78L193 96L192 105Z','currentColor',{opacity:'.54'})
    svg.append(make('circle',{cx:179,cy:74,r:5,fill:'#eeaa4a'}))
    const cover = 'M174 90H238Q248 90 245 101L224 178Q222 187 213 187H71Q62 187 60 178L45 109Q43 101 52 101H159Z'
    path(cover)
    path(cover,'#fff',{opacity:'.16'})
    path('M77 123H120V128H77ZM77 134H101V137H77Z','#fff',{opacity:'.86'})
    path('M192 90H211L204 125L196 118L185 125Z','#edb252')
    path('M51 26L54 36L64 39L54 42L51 52L48 42L38 39L48 36ZM251 140L253 147L260 149L253 151L251 158L249 151L242 149L249 147Z','#e4ab52')
    return svg
  }

  if (!brand) {
    const steps = [
      cfg.topicsDesk ? ['整理选题', '记录读者常问的问题，补充回答和参考依据。']
        : ['准备素材', '把目标受众、事实材料和表达语气记入档案。'],
      ['创作与审定', '选择体裁写下草稿，核对正文后审定入库。'],
      cfg.calendar ? ['安排发布', '确定发布时间与渠道，手动发布后记录结果。']
        : ['复用稿件', '在内容库查找原稿，复制正文或另存新稿。']
    ]
    s.main.append(el('div', { class: 'stack' },
      el('section', { class: 'ov-welcome' },
        el('div', {},
          el('h2', {}, '建立第一份' + cfg.entity + '档案'),
          el('p', {}, '先填名称，其余资料可稍后补充。', el('br'), '每个' + cfg.entity + '的素材与稿件分开管理。'),
          create),
        folder()),
      el('section', { class: 'panel ov-guide' },
        el('h3', {}, '创作流程'),
        el('ol', {}, steps.map(([title,detail]) => el('li', {}, el('strong', {}, title), el('p', {}, detail)))),
        el('div', { class: 'ov-types' }, el('strong', {}, '支持体裁'), cfg.formats.map(f => f.label).join(' · ')))))
    return
  }

  const today = s.today()
  const belongs = item => item.brandId === brand.id
  const docs = s.docs.filter(belongs).sort((a, b) => b.updated - a.updated)
  const enabled = d => cfg.formats.some(f => f.id === d.format)
  const drafts = docs.filter(d => d.status === 'draft' && enabled(d))
  const review = drafts.find(d => d.text?.trim())
  const draft = review || drafts[0]
  const linked = new Set(docs.map(d => d.signalId))
  const gaps = cfg.insights ? s.signals.filter(r => r.mentioned === false && !linked.has(r.id))
    .sort((a, b) => b.date.localeCompare(a.date)) : []
  const gap = gaps[0]
  const inspect = () => s.go('insights', { signalId: gap.id })
  const tasks = cfg.calendar ? s.tasks.filter(belongs) : []
  const pending = tasks.filter(t => t.status === 'planned').sort((a, b) => a.at.localeCompare(b.at))
  const day = t => t.at.slice(0, 10)
  const scheduled = new Set(tasks.map(t => t.docId))
  const ready = cfg.calendar && docs.find(d => d.status === 'approved' && enabled(d) && d.text?.trim() && !scheduled.has(d.id))
  const topics = cfg.topicsDesk && s.db.topics.filter(belongs).sort((a, b) => b.updated - a.updated)
  const openTask = t => s.go('calendar', { date: day(t), highlight: t.id })
  const edit = d => s.go('compose', { docId: d.id })
  const view = d => s.go('library', { docId: d.id })
  const title = item => item.title || '未命名稿件'
  const when = t => [t.at.replace('T', ' '), t.channel].filter(Boolean).join(' · ')
  const task = pending[0] && (day(pending[0]) <= today || (!ready && !draft)) ? pending[0] : null
  const badges = []

  // Keep the same local deadline as the calendar without interrupting a focused control.
  function status(t) {
    const badge = el('span')
    badges.push(() => {
      const label = Date.parse(t.at) < Date.now() ? '已逾期' : day(t) === today ? '今日待办' : '接下来'
      if (badge.textContent !== label) badge.textContent = label
    })
    return badge
  }

  function nextStep() {
    const prompt = (label, text, detail, action) => el('section', { class: 'ov-next toolbar' },
      el('div', {}, el('span', { class: 'eyebrow' }, label), el('h3', {}, text), detail && note(detail)), action)
    if (task) return prompt(status(task), title(task), when(task),
      btn('查看安排', () => openTask(task), 'primary'))
    if (ready) return prompt('已审定 · 待排期', title(ready), s.fmt(ready.format).label,
      btn('安排时间', () => s.go('calendar', { docId: ready.id }), 'primary'))
    if (review) return prompt('草稿 · 可审定', title(review), s.fmt(review.format).label,
      btn('核对并审定', () => edit(review), 'primary'))
    if (draft) return prompt('最近的草稿', title(draft), s.fmt(draft.format).label,
      btn('继续编辑', () => edit(draft), 'primary'))
    if (gap) return prompt('回答未提及品牌 · 尚无关联稿件', gap.question, gap.date + ' · ' + gap.source,
      btn('查看回答', inspect, 'primary'))
    if (topics && !docs.length) return topics.length
      ? prompt('从选题开始', topics[0].question, '在选题库选择体裁，带入已有资料。',
        btn('打开选题库', () => s.go('topics'), 'primary'))
      : prompt('开始创作', '你的读者最关心什么？', '记下一个问题和参考资料，或直接在下方选择体裁。',
        btn('新建选题', () => s.go('topics', { create: true }), 'primary'))
    return null
  }

  function otherActions() {
    const actions = [
      task && ready && btn('安排时间', () => s.go('calendar', { docId: ready.id })),
      (task || ready) && draft && btn(review ? '核对并审定' : '继续编辑', () => edit(draft)),
      (task || ready || draft) && gap && btn('未提及且未关联稿件 · ' + gaps.length + ' 条回答，查看最新', inspect)
    ].filter(Boolean)
    return actions.length ? row(...actions) : null
  }

  function timeline() {
    const rest = pending.filter(t => t !== task)
    if (!rest.length) return null
    return panel(heading('待办时间线', btn('查看日历', () => s.go('calendar'))),
      rest.slice(0, 4).map(t => el('div', { class: 'ov-event' },
        note([status(t), ' · ', when(t)]), el('strong', {}, title(t)),
        row(btn('查看待办', () => openTask(t)), docs.some(d => d.id === t.docId)
          && btn('查看原稿', () => s.go('library', { docId: t.docId }))))),
      rest.length > 4 && note('另有 ' + (rest.length - 4) + ' 项，请在日历中查看。'))
  }

  function updated(d) {
    const date = new Date(d.updated)
    return date.toLocaleDateString('zh-CN', {
      year: date.getFullYear() === Number(today.slice(0, 4)) ? undefined : 'numeric',
      month: 'numeric', day: 'numeric'
    })
  }

  function recent() {
    const list = docs.filter(d => d !== (task ? null : ready || draft))
    if (!list.length) return null
    return panel(heading('最近稿件', btn('全部稿件', () => s.go('library'))),
      list.slice(0, 4).map(d => el('div', { class: 'ov-doc toolbar' },
        el('div', {}, row(el('span', { class: 'pill' }, d.status === 'draft' ? '草稿' : '已审定'),
          note(s.fmt(d.format).label + ' · ' + updated(d))),
          el('strong', {}, title(d))),
        d.status === 'draft' && enabled(d)
          ? btn('编辑草稿', () => edit(d))
          : btn('查看稿件', () => view(d)))))
  }

  const upcoming = timeline()
  const latest = recent()
  s.main.append(el('div', { class: 'stack' },
    el('div', { class: 'toolbar' },
      el('h2', { id: 'active-brand-name' }, brand.name),
      row(btn('编辑资料', () => s.go('brands', { brandId: brand.id })),
        s.db.brands.length > 1 && btn('切换' + cfg.entity, () => s.go('brands')), create)),
    nextStep(), otherActions(),
    (latest || upcoming) && el('div', { class: 'grid ov-lists' }, latest, upcoming),
    panel(heading('选择创作体裁', topics && docs.length > 0
      ? btn('从选题库开始', () => s.go('topics')) : null),
      el('div', { class: 'ov-formats' }, cfg.formats.map(f =>
        btn([el('strong', {}, '写' + f.label), note(f.hint)],
          () => s.go('compose', { format: f.id }), 'ov-format', { 'aria-label': '写' + f.label }))),
      el('details', {}, el('summary', {}, '选题参考'), el('p', {}, cfg.topics.join(' · '))))
  ))
  if (badges.length) {
    const tick = () => s.today() === today ? badges.forEach(update => update()) : s.refresh()
    const timer = setInterval(tick, 15000)
    s.onLeave(() => clearInterval(timer))
    tick()
  }
}
