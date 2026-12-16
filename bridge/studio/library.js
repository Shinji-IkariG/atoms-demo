function library(s) {
  const { el, btn, field, cfg, brand, main } = s;
  const box = (classes, ...nodes) => el('div', { class: classes }, nodes);
  const muted = text => el('p', { class: 'muted' }, text);
  const option = (value, label) => el('option', { value }, label);
  const current = id => cfg.formats.find(f => f.id === id);
  const formats = () => cfg.formats.map(f => option(f.id, f.label));
  const label = id => current(id)?.label || '原格式：' + id + '（已停用，只读）';
  const back = () => s.go('library');
  const create = () => s.go('compose');

  if (!brand) {
    main.append(s.empty('先选择' + cfg.entity, '选择后即可查看对应的稿件和创作记录。',
      btn('管理' + cfg.entity, () => s.go('brands'), 'primary')));
    return;
  }

  const docs = s.docs.filter(d => d.brandId === brand.id).sort((a, b) => b.updated - a.updated);
  const tasks = cfg.calendar ? s.tasks.filter(t => t.brandId === brand.id) : [];
  const heading = d => d.title.trim() || '未命名稿件';
  const meta = d => box('row',
    el('span', { class: 'pill' }, label(d.format)),
    el('strong', { class: d.status === 'approved' ? 'lib-approved' : 'muted' },
      d.status === 'approved' ? '已审核' : '草稿'),
    el('small', { class: 'muted' }, new Date(d.updated).toLocaleString('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }) + ' 更新'));

  function related(doc) {
    const linked = tasks.filter(t => t.docId === doc.id).sort((a, b) => a.at.localeCompare(b.at));
    return box('panel stack',
      el('h3', {}, '关联任务（' + linked.length + '）'),
      !linked.length && current(doc.format) && muted(doc.status === 'approved' ? '暂无排期。' : '请先在编辑页审核稿件，再安排日历。'),
      linked.map(t => box('card stack',
        box('row', el('strong', {}, t.at.replace('T', ' ')), t.channel,
          el('span', { class: 'pill' }, t.status === 'done' ? '已完成' : '待办')),
        el('span', {}, t.title),
        (t.title !== doc.title || t.text !== doc.text) && muted('排期时的稿件与当前版本不同。'),
        btn('在日历中查看', () => s.go('calendar', { date: t.at.slice(0, 10), highlight: t.id }))
      )));
  }

  function evidence(doc) {
    if (!cfg.insights || !doc.signalId) return null;
    const item = s.signal(doc.signalId);
    function detach() {
      s.confirm('仅解除这篇稿件与原始回答的关联？回答和其他稿件仍保留。已写入标题、要求和正文的文字不会移除。', () => {
        if (!s.live()) return;
        const next = s.db.docs.map(d => {
          if (d.brandId !== brand.id || d.id !== doc.id || d.signalId !== doc.signalId) return d;
          // Old manuscripts can contain quoted material after the link is gone.
          const copy = { ...d, privateDraft: true };
          delete copy.signalId;
          return copy;
        });
        if (s.commit({ ...s.db, docs: next }, '已解除当前稿件的引用')) s.refresh();
      });
    }
    return box('card stack',
      item ? el('details', {}, el('summary', {}, '引用回答 · ' + item.source + ' · ' + item.date),
        box('lib-text', s.signalText(item))) : muted('未找到当前' + cfg.entity + '的原始回答。'),
      box('row', item && btn('查看原始记录', () => s.go('insights', { signalId: item.id })),
        btn('解除引用', detach)));
  }

  function detail(doc) {
    const active = current(doc.format);
    const target = el('select', { value: active ? doc.format : '' },
      !active && option('', '请选择新稿格式'), formats());
    const hint = muted(active?.hint || '原格式已停用。请选择当前格式另存为新稿。');
    const createDraft = btn(active ? '创建新稿' : '另存为新稿', () => {
      if (current(target.value)) s.go('compose', { format: target.value, parentId: doc.id });
    }, 'secondary', { disabled: !active });
    target.addEventListener('change', () => {
      const selected = current(target.value);
      hint.textContent = selected?.hint || '请选择新稿格式。';
      createDraft.disabled = !selected;
    });
    const docId = doc.id;
    const from = docs.find(d=>d.id===doc.parentId);
    const topic = cfg.topicsDesk && s.db.topics.find(t=>t.brandId===brand.id && t.id===doc.topicId);
    const children = docs.filter(d=>d.parentId===docId);
    const origin = s.params.calendarReturn;
    const canReturn = cfg.calendar && origin?.brandId === brand.id && tasks.some(t =>
      t.id === origin.highlight && t.docId === docId && t.at.slice(0, 10) === origin.date);
    main.append(box('stack lib-detail',
      box('row', canReturn && btn('返回日历', () => s.go('calendar', origin)),
        btn('返回内容库', back), el('span', { class: 'eyebrow' }, brand.name)),
      box('panel stack', meta(doc), el('h2', {id:'library-title'}, heading(doc)),
        (topic || from || children.length>0) && box('row',
          topic && btn('选题 · '+topic.question,()=>s.go('topics',{topicId:topic.id})),
          from && btn('来源 · '+label(from.format),()=>s.go('library',{docId:from.id})),
          children.map(child=>btn('衍生稿 · '+label(child.format)+' · '+heading(child),()=>s.go('library',{docId:child.id})))),
        active && doc.format==='script' && current('video') && btn('从脚本制作分镜',()=>s.go('compose',{
          format:'video',title:doc.title+' · 分镜',parentId:doc.id
        })) ,
        evidence(doc),
        doc.brief.trim() && box('stack', el('strong', {}, '创作要求'), box('lib-text', doc.brief)),
        box('row',
          active && btn('打开编辑', () => s.go('compose', { docId, calendarReturn: canReturn ? origin : undefined }), 'primary'),
          btn('复制正文', () => s.share(doc.text), 'secondary', { disabled: !doc.text.trim() }),
          active && cfg.calendar && doc.status === 'approved' &&
            btn('加入日历', () => s.go('calendar', { docId }))
        )),
      box('split',
        box('stack', el('h3', {}, active ? active.label + '预览' : '原稿正文'),
          s.media(doc.format, doc.title, doc.text),
          active && el('details', { class: 'panel' }, el('summary', {}, '查看纯文本正文'),
            box('lib-text', doc.text || '暂无正文'))),
        box('stack',
          box('panel stack', el('h3', {}, '基于此稿再创作'),
            field('新稿格式', target), hint,
            muted('将标题、要求和正文带入新稿。请按所选格式改写，保存后原稿仍保留。'),
            createDraft),
          cfg.calendar && related(doc))
      )));
  }

  if (s.params.docId) {
    const doc = docs.find(d => d.id === s.params.docId);
    if (doc) detail(doc);
    else main.append(s.empty('未找到稿件', '当前' + cfg.entity + '的内容库中没有这篇稿件。',
      btn('返回内容库', back)));
    return;
  }

  if (!docs.length) {
    main.append(s.empty(brand.name + ' 还没有稿件', '保存后可在这里预览、编辑或基于原稿再创作。',
      btn('创作第一篇', create, 'primary')));
    return;
  }

  const query = el('input', { type: 'search', onInput: render });
  const format = el('select', { onChange: render }, option('', '全部格式'), formats());
  const status = el('select', { onChange: render },
    option('', '全部状态'), option('draft', '草稿'), option('approved', '已审核'));
  const count = el('span', { role: 'status', class: 'muted' });
  const list = box('grid lib-results');
  function clear() {
    query.value = format.value = status.value = '';
    render();
    query.focus();
  }
  function render() {
    const term = query.value.trim().toLowerCase();
    const matches = docs.filter(d =>
      (!format.value || d.format === format.value) &&
      (!status.value || d.status === status.value) &&
      (!term || [d.title, d.brief, d.text].some(v => v.toLowerCase().includes(term))));
    count.textContent = '显示 ' + matches.length + ' / ' + docs.length + ' 篇 · 最近更新优先';
    list.replaceChildren(...matches.map(d => {
      const linked = tasks.filter(t => t.docId === d.id);
      return el('article', { class: 'card stack' }, meta(d),
        el('h3', {}, heading(d)),
        box('muted lib-excerpt', d.text.trim() || d.brief.trim() || '暂无正文'),
        linked.length > 0 && muted('关联任务 ' + linked.length + ' 项 · 待办 ' +
          linked.filter(t => t.status === 'planned').length + ' 项'),
        box('row', btn('查看详情与预览', () => s.go('library', { docId: d.id })),
          current(d.format) && btn('编辑', () => s.go('compose', { docId: d.id }))));
    }));
    if (!matches.length) list.append(s.empty('没有匹配的稿件', '请尝试其他关键词或清除筛选条件。'));
  }
  main.append(box('stack lib-index',
    box('row', el('h2', {}, brand.name + ' · 内容库'), btn('新建稿件', create, 'primary')),
    box('panel stack',
      box('grid', field('搜索标题、创作要求或正文', query), field('内容格式', format), field('审核状态', status)),
      box('row', count, btn('清除筛选', clear))),
    list));
  render();
}
