import { ArrowUpRight, Check } from 'lucide-react'

export const themes = [
  { id: 'paper', label: '杂志排版', detail: '暖白纸感 · 衬线字体', prompt: '暖白纸张质感、浓黑衬线标题、细线分栏与橙红色点缀，采用留白充足的杂志排版。' },
  { id: 'glass', label: '柔光渐变', detail: '轻透分层 · 雾紫色', prompt: '柔和的雾紫和浅蓝色调，局部柔光渐变，轻透的分层面板，圆润但不拥挤。' },
  { id: 'night', label: '暗色科技', detail: '深色界面 · 荧光绿', prompt: '近黑色背景，荧光青绿点缀，清晰的细线与高对比数据，克制使用等宽字体。' },
  { id: 'forest', label: '自然手札', detail: '苔绿色 · 有机图形', prompt: '米白与苔绿色系，用抽象叶片、手绘线条和有机图形表达亲切、自然的气质。' },
  { id: 'mono', label: '极简网格', detail: '黑白对比 · 严格对齐', prompt: '纯黑与白，大号无衬线标题、严格网格、纤细分隔线，用字重和间距划分层级。' },
  { id: 'candy', label: '轻松趣味', detail: '高饱和色 · 粗描边', prompt: '明亮奶黄、天蓝和粉色，几何贴纸图形，深色粗描边、硬阴影和俏皮的圆体字。' },
] as const
export type Theme = typeof themes[number]
export function Styles({ choose, selected, all }: { choose: (theme: Theme) => void, selected?: string, all: boolean }) {
  return <ul className="style-grid">
    {themes.slice(0, all ? themes.length : 3).map(t => <li key={t.id}>
      <button className={'mood ' + t.id} aria-pressed={selected === t.id}
        onClick={() => choose(t)} aria-label={'采用' + t.label + '风格'}>
        <span className="sample" aria-hidden="true">
          {t.id === 'paper' && <><span className="paper-top">FOLIO <i/> VOL. 03</span><em>Forma.</em><span className="shape"/><span className="page-lines"/></>}
          {t.id === 'glass' && <><span className="orb"/><span className="glass-card"><b>08:24</b><i/><span className="bars">{[8,13,22,10,17,28,19,12,7,19,24,10].map((h,i) => <i key={i} style={{height:h}}/>)}</span></span></>}
          {t.id === 'night' && <><span className="night-label">◈　Signal</span><strong>+24.8%</strong>
            <svg viewBox="0 0 300 72" preserveAspectRatio="none" fill="none"><path d="M-3 55 24 48 36 53 58 41 68 43 98 21 111 32 127 22 155 46 173 34 189 37 205 26 219 30 245 12 255 16 280 2 304 10" stroke="currentColor" strokeWidth="2.1"/><circle cx="245" cy="12" r="4" fill="currentColor"/></svg></>}
          {t.id === 'forest' && <><i/><i/><i/><em>Leaf</em></>}
          {t.id === 'mono' && <><span>GRID<span>®</span></span><i/></>}
          {t.id === 'candy' && <><i>✳</i><i>✿</i><em>Play!</em></>}
        </span>
        <span className="sample-info"><b>{t.label}</b><small>{t.detail}</small>
          {selected === t.id ? <Check size={17}/> : <ArrowUpRight size={17}/>}</span>
      </button>
    </li>)}
  </ul>
}
