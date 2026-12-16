function brands(s) {
  const { el, btn, field } = s
  const entity = s.cfg.entity
  const list = s.db.brands
  const editing = s.params.create ? null : s.params.brandId
    ? list.find(item => item.id === s.params.brandId)
    : s.brand
  const directory = el('section', { class: 'panel stack' },
    el('div', { class: 'toolbar' },
      el('h2', {}, entity + '列表（' + list.length + '）'),
      editing && btn('新建' + entity, () => s.go('brands', { create: true }))))
  if (editing === undefined && s.params.brandId && !s.params.create) {
    directory.append(el('p', { role: 'alert' }, '找不到指定的' + entity + '，请重新选择或新建。'))
  }

  const name = el('input', {
    id: 'brand-name', type: 'text', value: editing?.name ?? '',
    'aria-required': 'true', 'aria-describedby': 'brand-error'
  })
  const error = el('div', { id: 'brand-error', role: 'alert' })
  const audience = el('textarea', { rows: 2, value: editing?.audience ?? '' })
  const facts = el('textarea', { rows: 5, value: editing?.facts ?? '' })
  const voice = el('textarea', { rows: 2, value: editing?.voice ?? '' })
  const inputs = [name, audience, facts, voice]
  const original = inputs.map(input => input.value)
  const changed = () => inputs.some((input, i) => input.value !== original[i])
  const key = value => value.trim().normalize('NFKC').toLowerCase()

  function activate(id) {
    function switchBrand() {
      if (!s.live()) return
      if (id !== s.db.active && !s.commit({ ...s.db, active: id }, '已切换' + entity)) return
      s.markDirty(false)
      s.go('overview')
    }
    if (changed()) s.confirm('离开将放弃未保存的资料，继续进入概览吗？', switchBrand)
    else switchBrand()
  }

  if (!list.length) directory.append(el('p', { class: 'muted' },
    '还没有' + entity + '。填写名称即可开始，其他资料可以随时补充。'))
  for (const item of list) {
    const active = item.id === s.db.active
    const selected = item.id === editing?.id
    directory.append(el('article', { class: 'card stack' },
      el('div', { class: 'row' },
        el('strong', {}, item.name),
        active && el('span', { class: 'pill' }, '当前'),
        selected && el('span', { class: 'pill' }, '编辑中')),
      el('div', { class: 'row' },
        btn(active ? '进入概览' : '切换', () => activate(item.id), 'secondary',
          { 'aria-label': active ? '进入' + item.name + '概览' : '切换到' + item.name }),
        !selected && btn('编辑', () => s.go('brands', { brandId: item.id }), 'secondary',
          { 'aria-label': '编辑' + item.name }))))
  }

  function save(event) {
    event.preventDefault()
    if (!s.live()) return
    const value = name.value.trim()
    const duplicate = s.db.brands.some(item =>
      item.id !== editing?.id && key(item.name) === key(value))
    if (!value || duplicate) {
      error.textContent = value ? '该名称已存在，请换一个名称。' : '请输入' + entity + '名称。'
      name.setAttribute('aria-invalid', 'true')
      name.focus()
      return
    }
    const record = {
      ...editing, id: editing?.id ?? s.uid(), name: value,
      audience: audience.value, facts: facts.value, voice: voice.value, updated: Date.now()
    }
    const next = editing
      ? s.db.brands.map(item => item.id === record.id ? record : item)
      : [...s.db.brands, record]
    if (!s.commit({ ...s.db, brands: next, active: record.id }, '本页已更新' + entity + '资料，保存结果请看页面提示')) return
    s.markDirty(false)
    s.go('overview')
  }

  const form = el('form', {
    class: 'panel stack', onSubmit: save,
    onInput(event) {
      if (event.target === name) {
        error.textContent = ''
        name.removeAttribute('aria-invalid')
      }
      s.markDirty(changed())
    }
  },
  el('h2', {}, editing ? '编辑' + entity + '资料' : '新建' + entity),
  el('p', { class: 'muted' }, editing
    ? '修改名称不会影响已有内容。保存后进入该' + entity + '的概览。'
    : '保存后将进入新' + entity + '的概览。'),
  field(entity + '名称（必填）', name),
  error,
  field('目标受众（选填）', audience, '写给谁看？他们最关心什么？'),
  field('事实材料（选填）', facts, '记录已核实的产品信息、数据及来源，避免填写敏感信息。'),
  field('表达语气（选填）', voice, '可以写下偏好的措辞和需要避开的说法。'),
  el('div', { class: 'row' },
    el('button', { id: 'brand-save', type: 'submit', class: 'primary' },
      editing ? '保存修改' : '创建' + entity),
    btn('返回概览', () => s.go('overview'))))
  s.main.append(el('div', { class: 'split' }, form, directory))
}
