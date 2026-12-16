function studioMount(cfg, routes, preview, assistant) {
  const $ = selector => document.querySelector(selector)
  const base = $('#studio'), picker = $('#studio-context'), status = $('#st-status')
  const key = 'editorialWorkspace1'
  let db = {brands:[],docs:[],tasks:[],signals:[],topics:[],active:''}
  let invalid = ''
  const duplicateBrands = brands => new Set(brands.map(x=>x.id)).size !== brands.length
  const collision = cfg.entity + '档案标识重复，已停止写入'
  try {
    const snapshot = window.appStore.get(key, null)
    if (snapshot !== null) {
      if (!snapshot || !['brands','docs','tasks','signals',...('topics' in snapshot?['topics']:[])].every(k =>
        Array.isArray(snapshot[k]) && snapshot[k].every(x => x && typeof x.id === 'string'))) throw Error()
      if (duplicateBrands(snapshot.brands)) invalid = collision
      else db = {...db,...snapshot}
    }
  } catch {
    invalid = '未能读取已有资料'
  }

  function el(tag, attrs={}, ...children) {
    const node = document.createElement(tag)
    for (const [key,val] of Object.entries(attrs || {})) {
      if (val == null || val === false || key === 'value') continue
      if (key.startsWith('on') && typeof val === 'function') node.addEventListener(key.slice(2).toLowerCase(), val)
      else if (key === 'className') node.className = val
      else node.setAttribute(key, val === true ? '' : String(val))
    }
    for (const item of children.flat(Infinity)) {
      if (item == null || item === false) continue
      node.append(item instanceof Node ? item : document.createTextNode(String(item)))
    }
    if (attrs?.value != null) node.value = String(attrs.value)
    return node
  }
  const btn = (label, handler, cls='secondary', attrs={}) =>
    el('button',{type:'button',class:cls,onClick:handler,...attrs},label)
  const field = (label, input, help) => el('label',{class:'stack'},el('span',{},label),input,
    help && el('small',{class:'muted'}, help))
  const empty = (title,desc,button) => el('div',{class:'empty stack'},el('strong',{},title),
    el('div',{class:'muted'},desc),button)
  function notify(message,kind='info') {
    status.setAttribute('data-kind',kind)
    status.textContent = message
    status.hidden = !message
    if (kind === 'error') status.scrollIntoView({block:'nearest'})
  }
  function dialog(title, body, accept, action) {
    const box = el('dialog',{'aria-labelledby':'st-dialog-title'})
    const close = () => box.close()
    box.append(el('div',{class:'stack'},el('h2',{id:'st-dialog-title'},title),body,
      el('div',{class:'row'},btn(action?'取消':'关闭',close),action && btn(accept,()=>{close();action()},'primary'))))
    box.addEventListener('close',()=>box.remove(),{once:true})
    base.append(box)
    box.showModal()
  }
  function share(text) {
    const copy = el('textarea',{rows:9,readOnly:true,value:text,'aria-label':'复制的文字'})
    dialog('复制到其他应用',el('div',{class:'stack'},copy,
      el('span',{class:'muted'},'请选中文字复制，再到目标渠道完成发布。'),btn('选中全部',()=>copy.select())))
    copy.select()
  }
  function confirm(message, action) {
    dialog('请确认',el('div',{},message),'确定',action)
  }
  function commit(next, success) {
    if (invalid || duplicateBrands(next.brands)) {
      notify(invalid || collision,'error')
      return false
    }
    try {
      if (!window.appStore.set(key,next)) {
        notify('项目存储空间不足。已保留这次编辑，请精简文字后重试。','error')
        return false
      }
      db = next
      notify(success || '本页已更新，保存结果请看页面提示')
      return true
    } catch {
      notify('这次更改未能保存。原资料保留，请稍后重试。','error')
      return false
    }
  }
  function today() {
    const d = new Date()
    return [d.getFullYear(), ('0'+(d.getMonth()+1)).slice(-2), ('0'+d.getDate()).slice(-2)].join('-')
  }
  // A top-level label is the legacy field. Pasted text in another field is indented.
  function targetChannel(doc) {
    if (typeof doc?.channel === 'string') return doc.channel.trim()
    return /^目标渠道：([^\r\n]*)$/m.exec(doc?.brief || '')?.[1].trim() || ''
  }
  function signalText(item) {
    return [item.question, '回答来源：' + item.source + '（' + item.date + '）',
      '手工记录：' + (item.mentioned ? '已提及' : '未提及'),
      item.note && '引用备注（待核对）：' + item.note].filter(Boolean).join('\n')
  }
  let dirty = false, generation = 0, cleanup = [], location = 'overview', context = {}
  const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('')
  function render(page, params={}) {
    ++generation
    for (const fn of cleanup.splice(0)) fn()
    dirty = false
    const tick = generation
    const brand = db.brands.find(x=>x.id===db.active) || db.brands[0] || null
    const mine = x => !!brand && x.brandId === brand.id
    const main = $('#st-main')
    const target = Object.hasOwn(routes,page) ? page : 'overview'
    location = target
    context = params
    picker.replaceChildren(...(brand ? db.brands.map(x=>el('option',{value:x.id},x.name))
      : [el('option',{value:''},'待添加'+cfg.entity)]))
    picker.disabled = !brand
    picker.value = brand?.id || ''
    for (const node of base.querySelectorAll('nav [data-page]')) {
      if (node.dataset.page === target) {
        node.setAttribute('aria-current','page')
        $('#st-heading').textContent = node.querySelector('.name').textContent
      } else node.removeAttribute('aria-current')
    }
    main.className = 'st-'+target
    main.replaceChildren()
    const live = () => tick === generation
    const s = {cfg, main, brand, page:target, params, get db(){return db},
      get docs(){return db.docs.filter(mine)}, get tasks(){return db.tasks.filter(mine)},
      get signals(){return db.signals.filter(mine)}, live, el,btn,field,empty,uid,today,share,confirm,
      targetChannel, signalText,
      signal:id=>cfg.insights && id && db.signals.find(x=>mine(x) && x.id===id),
      fmt:id=>cfg.formats.find(item=>item.id===id) || (id ? {id,label:'已停用格式 · '+id,hint:''} : cfg.formats[0]),
      onLeave:fn=>live() && cleanup.push(fn),
      markDirty:value=>{ if(live()) dirty = !!value },
      commit:(next,msg)=>live() && commit(next,msg), notify:(text,kind)=>live() && notify(text,kind),
      go:(p,arg)=>live() && go(p,arg), refresh:()=>live() && render(location,context),
      media:(formatId,title,text)=>preview(s,formatId,title,text),
      assist:opts=>assistant?assistant(s,opts):document.createDocumentFragment(),
    }
    if (invalid) main.append(empty(invalid,'为保护原有内容，当前不会覆盖数据。请返回项目导出原有记录。'))
    else if (!brand && !['brands','overview'].includes(target)) main.append(empty('先添加'+cfg.entity,
      '这样稿件与后续操作就能归到同一份档案。',btn('新建'+cfg.entity,()=>go('brands',{create:true}),'primary')))
    else routes[target](s)
  }
  function protect(action) {
    if (dirty) {
      confirm('有编辑尚未保存，继续会放弃这些修改。仍要继续吗？',action)
      return false
    }
    action()
    return true
  }
  function go(page, params={}) {
    return protect(()=>{
      render(page, params)
      window.scrollTo({top:0,behavior:'instant'})
    })
  }
  picker.addEventListener('change',()=>{
    const id = picker.value
    picker.value = db.active || db.brands[0]?.id || ''
    if (!db.brands.some(b=>b.id===id)) return
    protect(()=>{
      if (commit({...db,active:id},'已切换到新的工作区')) render('overview')
    })
  })
  for (const node of base.querySelectorAll('[data-page]')) node.addEventListener('click',()=>{
    if (node.dataset.page === location && !node.dataset.reset) return
    go(node.dataset.page,node.dataset.create ? {create:true} : {})
  })
  base.querySelector('.studio-copy-help').addEventListener('click',()=>{
    dialog('工作区说明',el('div',{class:'stack'},cfg.focus,
      el('p',{},'在线保存的资料属于本项目，各版本共用。离线导出从空数据开始，只在本浏览器保留。'),
      cfg.ai && el('p',{},'文字由你手动填写或逐次确认后生成，离线使用时可手动编写。'),
      cfg.calendar && el('p',{},'日历用设备本地时间。任务需要人工执行，关闭页面后没有后台推送或发布。'),
      cfg.insights && el('p',{},'分析只使用手工记录的观测样本，不提供实时排名。')))
  })
  render('overview')
}
