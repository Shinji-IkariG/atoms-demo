import { readFileSync } from 'node:fs'
import { knownBody } from './known-body.ts'
import { sourceFiles, type SourceFiles } from '../../shared/contracts.ts'
import { parseStudio, type StudioConfig } from './spec.ts'
import type { Selection } from './selection.ts'

// This list is entirely host-owned. Model input controls data, never module paths.
const modules = ['overview','brands','topics','compose','library','calendar','insights','assist','media'] as const
const read = (name:string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const parts = new Map(modules.map(k => [k, { js:read(k+'.js'), css:read(k+'.css') }]))
const mount = read('mount.js')
const theme = read('theme.css')
const signature = '/* editorial components v1 */\n;(()=>{\n"use strict"\nconst config = '
const escapeText = (s:string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')

function shell(cfg:StudioConfig, topicsDesk:boolean) {
  const name = escapeText(cfg.title)
  const entity = escapeText(cfg.entity)
  const pages = [
    ['overview','概览','M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
    ['brands',entity+'档案','M4 21V5h11v16M15 10h5v11M2 21h20M8 9h3M8 13h3M8 17h3'],
    ...(topicsDesk ? [['topics','选题库','M4 4h16v12H9l-5 4zM8 8h8M8 12h5']] : []),
    ['compose','创作中心','M4 15v5h5L21 8l-5-5zM13 6l5 5M4 20l5-1'],
    ['library','内容库','M4 4h5v16H4zM12 6l5-2 4 15-5 1zM4 15h5'],
    ...(cfg.calendar ? [['calendar','营销日历','M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M7 14h2M12 14h2M7 17h2']] : []),
    ...(cfg.insights ? [['insights','提及观察','M3 4v17h18M7 16v-4M12 16V7M17 16v-6']] : []),
  ]
  const buttons = pages.map(([key,label,d]) =>
    '<button type="button" data-page="'+key+'"><svg aria-hidden="true" class="nav-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+d+'"/></svg><span class="name">'+label+'</span></button>').join('\n')
  return [
    '<div id="studio"><aside class="rail"><div class="identity">',
    '<span class="mark" aria-hidden="true">'+escapeText(Array.from(cfg.title)[0]!)+'</span>',
    '<span class="identity-title">'+name+'</span></div>',
    '<select id="studio-context" aria-label="当前'+entity+'"></select>',
    '<nav aria-label="工作区">'+buttons+'</nav>',
    '<div class="rail-footer">'+escapeText(cfg.subtitle)+'</div></aside>',
    '<div class="work"><header class="topbar"><h1 id="st-heading">概览</h1>',
    '<div class="actions"><button class="studio-copy-help" type="button">使用说明</button>',
    '<button class="primary" data-page="compose" data-reset="true" type="button">＋ 新建稿件</button></div></header>',
    '<div class="storage-note">在线资料保存在项目内，各版本共用。离线副本独立保存。</div>',
    '<div id="st-status" role="status" hidden></div>',
    '<main id="st-main"></main></div></div>',
  ].join('\n')
}

export function compileStudio(input:StudioConfig, topicsDesk=false): SourceFiles {
  const cfg = parseStudio(input)
  const selected = modules.filter(k=> k==='topics' ? topicsDesk : k==='assist' ? cfg.ai : k==='calendar' ? cfg.calendar :
    k==='insights' ? cfg.insights : true)
  const routes = selected.filter(k=>k!=='assist' && k!=='media')
  const js = [signature+JSON.stringify({studio:cfg,topicsDesk})+';',mount,...selected.map(k=>parts.get(k)!.js),
    'studioMount({...config.studio,topicsDesk:config.topicsDesk}, {'+routes.join(',')+'}, media, '+(cfg.ai?'assist':'null')+')','})()'].join('\n')
  const css = [theme,':root {--accent:'+cfg.accent+'}', ...selected.map(k=>parts.get(k)!.css)].join('\n')
  return sourceFiles.parse({html:shell(cfg,topicsDesk), css, js})
}

// Never regenerate over a hand-edited app. Only recognize an exact, reproducible composition.
export function readComposition(files: SourceFiles | null | undefined): Selection | null {
  if(!files?.js.startsWith(signature)) return null
  try {
    const line = files.js.slice(signature.length).split(';\n',1)[0]!
    const {studio,topicsDesk} = JSON.parse(line)
    if (typeof topicsDesk!=='boolean') return null
    const cfg = parseStudio(studio)
    const canonical = compileStudio(cfg,topicsDesk)
    if(canonical.html!==files.html) return null
    const choice={studio:cfg,topicsDesk}
    if(canonical.js===files.js)return canonical.css===files.css ? choice : null
    const header=signature+JSON.stringify(choice)+';\n'
    return files.js.startsWith(header) && knownBody(choice,files.js.slice(header.length),files.css) ? choice : null
  } catch { return null }
}

export function readStudio(files:SourceFiles|null|undefined) {
  return readComposition(files)?.studio ?? null
}
