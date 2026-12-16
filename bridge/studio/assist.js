function assist(s, {format, source, accept, revision, busy}) {
  const {el, btn, field} = s
  // Display the full contract to the user before the two confirmation steps.
  const shotGuide = ['script','video'].includes(format.id)
    ? '\n逐镜输出，每镜只写一行，严格使用「镜头 1｜4秒｜画面：…｜口播：…」的格式，按顺序编号。秒数为 1 至 600 的整数，按内容和目标时长分配。画面和口播中不用分隔符，不加标题和表格。'
    : ''
  const instructionBox = el('textarea', {rows: 4, value: format.instruction + shotGuide, onInput: validate})
  const count = el('small', {class: 'muted'})
  const original = el('pre', {tabindex: 0, 'aria-label': '待发送原文'})
  const size = el('small', {class: 'muted'})
  const status = el('div', {role: 'status', 'aria-live': 'polite'})
  const prepare = btn('核对发送内容', review)
  const send = btn('申请生成候选稿', generate, 'primary')
  const cancel = btn('放弃本次结果', ignore)
  const preview = el('div', {class: 'stack'},
    el('div', {class: 'row'}, el('strong', {}, '本次原文'), size),
    original,
    el('small', {class: 'muted'}, '仅发送上方指令和原文。请移除敏感信息。每次需在工作区确认，发送后无法撤回，可能消耗账户额度。'),
    el('div', {class: 'row'}, send, cancel))
  const draft = el('textarea', {rows: 10, onInput: edit})
  const draftSize = el('small', {class: 'muted'})
  const apply = btn('采纳并替换正文', adopt, 'primary')
  const candidate = el('div', {class: 'stack'},
    field('候选稿（可编辑）', draft, '请核实事实。候选稿离开后失效，采纳后仍需手动保存。'),
    draftSize, el('div', {class: 'row'}, apply, btn('放弃候选稿', discard)))
  const root = el('section', {class: 'st-assist panel stack'},
    el('strong', {}, 'AI 辅助创作 · ', format.label),
    field('发送指令', instructionBox), count, prepare, preview, status, candidate)

  let snapshot = null
  let pending = false
  let ignored = false
  let left = false
  let edits = 0
  const live = () => !left && s.live() && root.isConnected
  const available = () => window.appAI?.available === true
  const changed = () => revision() !== snapshot.version || source() !== snapshot.input

  function problem(name, value, max) {
    if (typeof value !== 'string' || !value.trim()) return name + '不能为空或只有空白。'
    if (value.length > max) return name + '超出 ' + (value.length - max) + ' 个字符，请精简。'
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value))
      return name + '含无效字符或不可用的控制符，请检查。'
    return ''
  }

  function validate() {
    count.textContent = instructionBox.value.length + ' / 600（按 UTF-16 计数，含空白）'
    const error = problem('指令', instructionBox.value, 600) ||
      (snapshot && problem('原文', snapshot.input, 4000))
    send.disabled = pending || !snapshot || !!error || !available()
    status.textContent = error || (!available()
      ? '当前无法申请生成，可继续手写。恢复后请重新核对。'
      : snapshot ? '请核对指令和原文，素材有变动时请刷新。' : '')
  }

  function review() {
    if (!live() || pending || !candidate.hidden) return
    snapshot = {input: source(), version: revision()}
    original.textContent = snapshot.input
    size.textContent = snapshot.input.length + ' / 4000'
    preview.hidden = false
    prepare.textContent = '刷新发送内容'
    validate()
  }

  function ignore() {
    if (!pending || !live()) return
    ignored = true
    cancel.disabled = true
    status.textContent = '将忽略本次结果，已发内容无法撤回。请求结束后可再次申请。'
  }

  async function generate() {
    if (!live() || pending || !snapshot || !candidate.hidden) return
    if (changed()) {
      review()
      status.textContent = '编辑内容已变，原文已刷新，本次未发送。' + status.textContent
      return
    }
    validate()
    if (send.disabled) return
    const instruction = instructionBox.value
    const input = snapshot.input
    pending = true
    ignored = false
    cancel.hidden = false
    cancel.disabled = false
    instructionBox.readOnly = prepare.disabled = send.disabled = true
    status.textContent = '等待工作区确认或生成结果，可继续编辑正文。离开将放弃结果。'
    busy(true)
    try {
      const text = await window.appAI.generate({instruction, input})
      if (!live() || ignored) return
      if (!available()) {
        status.textContent = '生成权限已失效，请重新核对。'
        return
      }
      const error = problem('返回内容', text, 6000)
      if (error) {
        status.textContent = error
        return
      }
      draft.value = text
      candidate.hidden = false
      prepare.hidden = preview.hidden = true
      edit()
      status.textContent = changed()
        ? '编辑内容已有变化。候选稿基于此前的原文，请对照后再采纳。'
        : '候选稿已生成，正文保持原样。'
    } catch (error) {
      if (live() && !ignored)
        status.textContent = error?.message || '本次生成未完成，可重新核对后申请。'
    } finally {
      if (live()) {
        pending = false
        cancel.hidden = true
        prepare.disabled = false
        instructionBox.readOnly = !candidate.hidden
        send.disabled = !available()
        if (ignored) status.textContent = '已放弃本次结果。'
        // Keep format changes and saving locked until the candidate is resolved.
        if (candidate.hidden) busy(false)
      }
    }
  }

  function edit() {
    edits++
    const error = problem('候选稿', draft.value, 6000)
    draftSize.textContent = draft.value.length + ' / 6000 ' + error
    apply.disabled = !!error
  }

  function reset(message) {
    if (!candidate.hidden) busy(false)
    draft.value = ''
    snapshot = null
    original.textContent = ''
    candidate.hidden = preview.hidden = cancel.hidden = true
    prepare.hidden = instructionBox.readOnly = false
    prepare.textContent = '核对发送内容'
    status.textContent = message
  }

  function decide(message, action) {
    if (!live() || candidate.hidden || pending) return
    const version = revision()
    const input = source()
    const stamp = edits
    const text = draft.value
    s.confirm(message, () => {
      if (!live() || candidate.hidden || pending) return
      if (stamp !== edits || version !== revision() || input !== source() || text !== draft.value) {
        status.textContent = '确认期间内容已变，请重新核对后操作。'
        return
      }
      action(text)
    })
  }

  function adopt() {
    if (!live() || candidate.hidden || apply.disabled) return
    decide((changed() ? '生成后编辑内容已有变化。' : '') + '确定用候选稿替换当前正文？此操作不会保存。', text => {
      if (accept(text) !== true) {
        if (live()) status.textContent = '未替换正文，候选稿已保留，请重新核对。'
        return
      }
      if (live()) reset('已填入正文，请检查后手动保存。')
    })
  }

  function discard() {
    decide('确定放弃候选稿及其修改？当前正文会保留。', () => reset('已放弃候选稿。'))
  }

  s.onLeave(() => {
    left = true
    if (pending || !candidate.hidden) busy(false)
  })
  reset('')
  validate()
  return root
}
