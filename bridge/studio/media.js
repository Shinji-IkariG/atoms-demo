function media(s, formatId, title, text) {
  const el = s.el
  const root = el('section', { class: 'st-media stack', 'aria-label': '稿件预览' })
  const format = s.cfg.formats.find(item => item.id === formatId)
  if (!format) {
    root.append(el('small', { class: 'muted' }, '原格式：' + formatId + '（已停用，只读）'))
    if (title.trim()) root.append(el('h3', {}, title))
    root.append(el('pre', { class: 'reading' }, text || '暂无正文'))
    return root
  }
  const heading = title.trim()
  const body = text.trim().replace(/\r\n?/g, '\n')
  const movie = ['script', 'video'].includes(format.id)
  const cards = format.id === 'graphic'
  const label = format.label + (movie ? ' · 本地字幕预演（无音视频素材）' : cards ? ' · 图文卡片' : ' · 阅读预览')
  root.append(el('small', { class: 'muted' }, label))
  if (!body) {
    if (heading) root.append(el('h3', {}, heading))
    root.append(el('p', { class: 'muted' }, '填写正文后即可预览。'))
    return root
  }

  const lines = body.split('\n').map(line => line.trim())
  if (!movie && !cards) {
    const article = el('article', { class: 'reading' })
    if (heading) article.append(el('h3', {}, heading))
    for (const line of lines) {
      if (!line) continue
      const section = /^(?:#{1,6}\s+|【[^】]+】$|[一二三四五六七八九十]+、|第.{1,6}[章节周天]|.{1,24}[：:]$)/.test(line)
      article.append(el(section ? 'h4' : 'p', {}, section ? line.replace(/^#{1,6}\s+/, '') : line))
    }
    root.append(article)
    return root
  }

  // Keep directions and dialogue together when the author labels scenes.
  let marker = movie
    ? /^(?:分镜|镜头|场景|第\s*[\d一二三四五六七八九十]+\s*[幕场镜]|scene\b|\d{1,2}[:：]\d\d|\d+\s*(?:秒|s|[-~至—–]))/i
    : /^(?:封面|尾页|第\s*[\d一二三四五六七八九十]+\s*[页张]|(?:卡片|图|页|p)\s*\d+)/i
  const starts = line => marker.test(line.replace(/^[#*【[（(\s]+/, ''))
  if (movie && !lines.some(starts)) marker = /^画面/
  const marked = lines.some(starts)
  const paragraphs = lines.includes('') || lines.some(line => /^#|^---+|^===+/.test(line))
  const blocks = []
  let block = []
  function flush() {
    if (block.length) blocks.push(block.join('\n'))
    block = []
  }
  for (const line of lines) {
    if (/^(?:---+|===+)$/.test(line)) {
      flush()
      continue
    }
    if (marked ? starts(line) : !line || !paragraphs || /^#/.test(line)) flush()
    if (line) block.push(line)
  }
  flush()
  if (!blocks.length) blocks.push(body)

  // Bound dense passages, preferring sentence breaks over hard cuts.
  const pages = []
  const limit = movie ? 86 : 156
  for (const part of blocks) {
    const chars = Array.from(part)
    for (let i = 0; i < chars.length;) {
      let end = Math.min(i + limit, chars.length)
      if (end < chars.length) {
        for (let j = end; j > i + limit / 2; j--) {
          if (/[。！？；，、\n\s]/.test(chars[j - 1])) {
            end = j
            break
          }
        }
      }
      const piece = chars.slice(i, end).join('').trim()
      if (piece) pages.push(piece)
      i = end
    }
  }

  const count = pages.length
  const number = n => String(n).padStart(2, '0')
  const folio = el('strong')
  const copy = el('div', { class: 'copy' })
  const stage = el('div', { class: movie ? 'sheet cinema' : 'sheet' },
    el('div', { class: 'row' }, folio, el('small', {}, s.brand?.name || s.cfg.title)),
    heading && el('h3', {}, heading), copy)
  const unit = movie ? '镜' : '页'
  let index = 0
  let timer = null
  let elapsed = 0
  let started = 0
  let ended = false
  const previous = s.btn('上一' + unit, () => show(index - 1))
  const next = s.btn('下一' + unit, () => show(index + 1))
  const seek = el('input', {
    type: 'range', min: 1, max: count, value: 1, disabled: count === 1,
    onInput: () => show(Number(seek.value) - 1)
  })
  seek.style.marginInline = '0'
  const controls = el('div', { class: 'row' }, previous, next)
  root.append(stage)
  if (count > 1) root.append(s.field(movie ? '定位分镜' : '选择页码', seek))
  if (movie || count > 1) root.append(controls)

  function show(position) {
    index = Math.max(0, Math.min(position, count - 1))
    elapsed = 0
    started = performance.now()
    ended = false
    folio.textContent = number(index + 1) + ' / ' + number(count)
    seek.value = String(index + 1)
    seek.setAttribute('aria-valuetext', '第' + (index + 1) + unit + '，共' + count + unit)
    previous.disabled = index === 0
    next.disabled = index === count - 1
    stage.classList.toggle('alternate', cards && index % 2 === 1)
    const [lead, ...rest] = pages[index].split('\n')
    copy.replaceChildren(el(rest.length ? 'strong' : 'span', {}, lead))
    if (rest.length) copy.append('\n' + rest.join('\n'))
    if (movie) {
      progress.max = Math.max(3, Math.ceil(Array.from(pages[index]).length / 5))
      progress.value = 0
      duration.textContent = '本镜预计 ' + progress.max + ' 秒'
      play.textContent = timer === null ? '播放' : '暂停'
    }
  }
  if (cards) {
    show(0)
    return root
  }

  const progress = el('progress', { 'aria-label': '本镜播放进度' })
  const duration = el('small', { class: 'muted' })
  const play = s.btn('播放', () => {
    if (timer !== null) stop()
    else {
      if (ended) show(0)
      start()
    }
  }, 'primary')
  controls.prepend(play, s.btn('从头重播', () => {
    show(0)
    start()
  }))
  stage.append(progress)
  root.append(duration)
  let registered = false
  function stop() {
    if (timer === null) return
    elapsed += performance.now() - started
    clearInterval(timer)
    timer = null
    play.textContent = ended ? '重播' : '继续播放'
  }
  function start() {
    if (timer !== null || !root.isConnected || !s.live()) return
    if (!registered) {
      s.onLeave(stop)
      registered = true
    }
    play.textContent = '暂停'
    started = performance.now()
    timer = setInterval(() => {
      if (!root.isConnected || !s.live() || document.hidden) return stop()
      const seconds = (elapsed + performance.now() - started) / 1000
      progress.value = seconds
      if (seconds < progress.max) return
      if (index + 1 < count) show(index + 1)
      else {
        ended = true
        stop()
        duration.textContent = '预演结束'
      }
    }, 150)
  }
  show(0)
  return root
}
