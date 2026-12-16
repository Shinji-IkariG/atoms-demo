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
    root.append(el('p', { class: 'muted' }, movie ?
      '每镜写一行，如「镜头 1｜4秒｜画面：门口｜口播：你好」。未标时长时按字数估算。' : '填写正文后即可预览。'))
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

  // Only a leading time cue can set playback speed. Numbers in dialogue are content.
  const header = line => line.normalize('NFKC').replace(/^[#*【[(\s]+/, '').replace(/\s+/g, ' ')
  function secondsFor(part) {
    const first = header(part.split('\n', 1)[0])
      .replace(/^(?:(?:镜头|分镜|场景|scene)\s*[\d一二三四五六七八九十]+|第\s*[\d一二三四五六七八九十]+\s*[幕场镜])[\s|:、【】()[\]]*/i, '')
      .replace(/^时长\s*:?\s*/, '')
    const cue = /^(\d{1,5}(?::\d\d)?)(?:\s*(?:秒|s)?\s*[-~至—–]\s*(\d{1,5}(?::\d\d)?))?\s*(秒|s)?(?=$|[\s|:、,。)】\]])/i.exec(first)
    if (!cue) return
    const [, from, to, unit] = cue
    if (!unit && !(from.includes(':') && to?.includes(':'))) return
    if (!to && (from.includes(':') || /^\s*[-~至—–]/.test(first.slice(cue[0].length)))) return
    const read = value => {
      const [a, b] = value.split(':').map(Number)
      return b === undefined ? a : b < 60 ? 60 * a + b : NaN
    }
    const seconds = to ? read(to) - read(from) : read(from)
    if (seconds >= 1 && seconds <= 600) return seconds
  }

  // Keep directions and dialogue together when the author labels scenes.
  let marker = movie
    ? /^(?:分镜|镜头|场景|第\s*[\d一二三四五六七八九十]+\s*[幕场镜]|scene\b|\d{1,5}:\d\d|\d+\s*(?:秒|s\b|[-~至—–]))/i
    : /^(?:封面|尾页|第\s*[\d一二三四五六七八九十]+\s*[页张]|(?:卡片|图|页|p)\s*\d+)/i
  const starts = line => marker.test(header(line))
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

  // Omit duplicated cue metadata only for an unambiguous, numbered shot.
  function caption(part, position) {
    const fields = part.split(/[|｜]/).map(value => value.trim())
    const number = /^镜头\s*(\d+)$/.exec(fields[0])
    if (fields.length !== 4 || Number(number?.[1]) !== position ||
        !/^(?:\d+\s*(?:秒|s)?\s*[-~至—–]\s*)?\d+\s*(?:秒|s)$/i.test(fields[1]) ||
        !/^画面\s*[:：]/.test(fields[2]) || !/^口播\s*[:：]/.test(fields[3])) return part
    const lines = fields.slice(2).filter(line => !/^(?:画面|口播)\s*[:：]\s*$/.test(line))
    return lines.length ? lines.join('\n') : part
  }

  // Bound dense passages, preferring sentence breaks over hard cuts.
  const items = []
  let total = 0
  const limit = movie ? 86 : 156
  for (const part of blocks) {
    const pages = []
    const seconds = movie && secondsFor(part)
    const chars = Array.from(seconds ? caption(part, items.length + 1) : part)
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
    if (cards) {
      for (const page of pages) items.push({ pages: [page] })
    } else {
      const length = seconds || Math.max(3, Math.ceil(chars.length / 5))
      items.push({ pages, start: total, seconds: length, estimated: !seconds })
      total += length
    }
  }

  const count = items.length
  const number = n => String(n).padStart(2, '0')
  const folio = el('strong')
  const copy = el('div', { class: 'copy' })
  const stage = el('div', { class: movie ? 'sheet cinema' : 'sheet' },
    el('div', { class: 'row' }, folio, !movie && el('small', {}, s.brand?.name || s.cfg.title)),
    heading && el('h3', {}, heading), copy)
  const unit = movie ? '镜' : '页'
  let index = 0
  let page = 0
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
  const navigation = el('div', { class: 'row' }, previous, next)
  const clock = el('small', { class: 'muted' })
  if (movie) {
    const estimated = items.filter(item => item.estimated).length
    const summary = '共 ' + count + ' 镜 · ' + (estimated ? '预计' : '') + '总时长 ' + total + ' 秒'
    root.append(el('div', { class: 'row' }, el('strong', {}, summary), clock))
    if (estimated) root.append(el('small', { class: 'muted' },
      estimated + ' 镜未标时长或格式无效，已按字数估算。每镜可写 1 至 600 整秒，如「镜头 1｜4秒｜画面：门口｜口播：你好」。'))
  }
  root.append(stage)
  function updateTime() {
    const played = items[index].start + Math.floor(elapsed / 1000)
    const label = ended ? '预演结束' : '播放位置 ' + Math.floor(played / 60) + ':' + number(played % 60)
    if (clock.textContent !== label) clock.textContent = label
  }

  function display(part) {
    page = part
    const { pages, seconds, estimated } = items[index]
    folio.textContent = movie
      ? '第 ' + (index + 1) + ' 镜 · ' + (estimated ? '预计 ' : '') + seconds + ' 秒' +
        (pages.length > 1 ? ' · 字幕 ' + (page + 1) + '/' + pages.length : '')
      : number(index + 1) + ' / ' + number(count)
    const [lead, ...rest] = pages[page].split('\n')
    const speech = movie && /^口播\s*[:：]/.test(rest[0] || '')
    copy.replaceChildren(el(rest.length && !speech ? 'strong' : 'span', {}, lead))
    if (rest.length) copy.append('\n', el(speech ? 'strong' : 'span', {}, rest.join('\n')))
    if (movie) {
      subtitles.hidden = pages.length === 1
      back.disabled = !page
      forward.disabled = page === pages.length - 1
    }
  }
  function show(position, part = 0) {
    index = Math.max(0, Math.min(position, count - 1))
    ended = false
    seek.value = String(index + 1)
    seek.setAttribute('aria-valuetext', '第' + (index + 1) + unit + '，共' + count + unit)
    previous.disabled = index === 0
    next.disabled = index === count - 1
    stage.classList.toggle('alternate', cards && index % 2 === 1)
    display(part)
    if (movie) {
      const shot = items[index]
      elapsed = shot.seconds * 1000 * part / shot.pages.length
      started = performance.now()
      progress.max = shot.seconds
      progress.value = elapsed / 1000
      updateTime()
      play.textContent = timer === null ? '播放' : '暂停'
    }
  }
  if (cards) {
    if (count > 1) root.append(s.field('选择页码', seek), navigation)
    show(0)
    return root
  }

  const progress = el('progress', { 'aria-label': '本镜播放进度' })
  const back = s.btn('上一页字幕', () => show(index, page - 1))
  const forward = s.btn('下一页字幕', () => show(index, page + 1))
  const subtitles = el('div', { class: 'row' }, back, forward)
  const play = s.btn('播放', () => {
    if (timer !== null) { advance(); stop() }
    else {
      if (ended) show(0)
      start()
    }
  }, 'primary')
  const playback = el('div', { class: 'row' }, play, s.btn('从头重播', () => {
    show(0)
    start()
  }))
  stage.append(progress)
  root.append(el('div', { class: 'row' }, playback, count > 1 && navigation), subtitles)
  if (count > 1) root.append(s.field('定位分镜', seek))
  let registered = false
  function stop() {
    if (timer === null) return
    clearInterval(timer)
    timer = null
    play.textContent = ended ? '重播' : '继续播放'
  }
  function advance() {
    // Carry timer overrun into the next shot. Subtitle pages share one shot clock.
    const now = performance.now()
    let time = elapsed + now - started
    while (index + 1 < count && time >= progress.max * 1000) {
      time -= progress.max * 1000
      show(index + 1)
    }
    elapsed = time
    started = now
    progress.value = time / 1000
    const length = items[index].pages.length
    const part = Math.min(length - 1, Math.floor(time * length / (progress.max * 1000)))
    if (part !== page) display(part)
    if (time >= progress.max * 1000) {
      ended = true
      stop()
    }
    updateTime()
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
      advance()
    }, 80)
  }
  show(0)
  return root
}
