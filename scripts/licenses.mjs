// Run from the repository root after a frozen pnpm install. Never execute packages.
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative, isAbsolute, sep } from 'node:path'

const output = 'web/public/THIRD_PARTY_NOTICES.md'
const namePattern = /^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/i
const versionPattern = /^\d+\.\d+\.\d+(?:[-+][a-z0-9.+-]+)?$/i
const licenseName = /^(?:licen[cs]es?|copying|copyright|notices?|third[ _-]?party(?:[ _-]?notices?)?)(?:[. _-].*)?$/i
const markers = {
  MIT: ['permission is hereby granted', 'this permission notice', 'provided', 'liability'],
  ISC: ['permission to use', 'notice', 'provided', 'liable'],
  'BSD-2-Clause': ['redistribution', 'provided', 'liability'],
  'BSD-3-Clause': ['redistribution', 'endorse', 'provided', 'liability'],
}

class Review extends Error {}
function ensure(ok, message) {
  if (!ok) throw new Review(message)
}

function inside(base, path) {
  const part = relative(base, path)
  return part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part)
}

function read(base, name) {
  const path = realpathSync(join(base, name))
  ensure(inside(base, path), 'Linked input outside its package')
  return new TextDecoder('utf-8', { fatal:true }).decode(readFileSync(path)).replaceAll('\r\n', '\n')
}

function material(dir, id, spdx) {
  ensure(Object.hasOwn(markers, spdx), id + ' needs a license review')
  const files = readdirSync(dir, { withFileTypes:true }).filter(f => licenseName.test(f.name))
  const texts = files.map(f => {
    ensure(f.isFile() && /^[a-z0-9._ -]+$/i.test(f.name), id + ' has nonstandard notices')
    return [f.name, read(dir, f.name)]
  })
  // These exact releases put the MIT grant in the final README section.
  if (!files.length && ['pg-types@2.2.0', 'pgpass@1.0.5'].includes(id)) {
    const body = read(dir, 'README.md').split(/^##[ \t]+licen[cs]e[ \t]*\n+/im)
    ensure(body.length === 2 && !/^#/m.test(body[1]), id + ' README license changed')
    texts.push(['README.md · License', body[1]])
  }
  const plain = texts.map(pair => pair[1]).join(' ').toLowerCase().replace(/\s+/g, ' ')
  ensure(plain.includes('copyright') && markers[spdx].every(word => plain.includes(word)),
    id + ' is missing recognizable license or attribution text')
  // Lucide also ships a separate MIT grant for Feather-derived icons.
  if (id.startsWith('lucide-react@')) {
    ensure(plain.includes('feather') && markers.MIT.every(word => plain.includes(word)),
      id + ' requires review of the additional Feather notice')
  }
  return texts.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
}

function inventory(root) {
  const modules = realpathSync(join(root, 'node_modules'))
  const manifest = JSON.parse(read(root, 'package.json'))
  const lock = read(root, 'pnpm-lock.yaml')
  // Membership guard only. pnpm install --frozen-lockfile checks the resolution.
  const section = lock.split('\npackages:\n')[1]?.split('\nsnapshots:\n')[0]
  ensure(section && /^lockfileVersion: ['"]?9\.0['"]?$/m.test(lock), 'Expected pnpm lockfile v9')
  const locked = new Set([...section.matchAll(/^  '?([^'\s]+)'?:$/gm)].map(m => m[1]))
  const records = new Map()
  const seen = new Map()
  const queue = [{ dir:root, pkg:manifest, role:0 }]
  for (const { dir, pkg, role } of queue) {
    const names = new Set([
      ...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.optionalDependencies || {}),
      ...Object.keys(pkg.peerDependencies || {}),
    ])
    for (const name of names) {
      ensure(namePattern.test(name), 'Unexpected package name')
      const optional = Object.hasOwn(pkg.optionalDependencies || {}, name) ||
        (!Object.hasOwn(pkg.dependencies || {}, name) && pkg.peerDependenciesMeta?.[name]?.optional)
      // Traverse real package boundaries, even with pnpm's nested virtual store.
      // Avoid package exports restrictions and never fall back to global installs.
      const paths = dir === root ? [modules] : createRequire(join(dir, 'package.json')).resolve.paths(name)
      const base = paths?.find(path => inside(modules, path) && existsSync(join(path, name, 'package.json')))
      if (!base && optional) continue
      ensure(base, 'Missing production dependency ' + name)
      const child = realpathSync(join(base, name))
      ensure(inside(modules, child), 'Unexpected linked dependency ' + name)
      const data = JSON.parse(read(child, 'package.json'))
      const id = name + '@' + data.version
      ensure(data.name === name && versionPattern.test(data.version) && locked.has(id),
        'Check installed name, version and lockfile for ' + name)
      if (dir === root && pkg.dependencies?.[name]) {
        ensure(pkg.dependencies[name] === data.version, 'Expected exact installed version of ' + name)
      }
      const declarations = role === 2 || name.startsWith('@types/')
      const next = dir === root ? 0 : declarations ? 2 : 1
      if (seen.get(child) <= next) continue
      seen.set(child, next)
      const files = material(child, id, data.license)
      const current = records.get(id)
      ensure(!current || (current.spdx === data.license && JSON.stringify(current.files) === JSON.stringify(files)),
        'Conflicting copies of ' + id)
      records.set(id, { spdx:data.license, files, role:Math.min(current?.role ?? next, next) })
      queue.push({ dir:child, pkg:data, role:next })
    }
  }
  ensure(records.size, 'No production dependencies found')
  return records
}

function block(text) {
  ensure(text.trim() && !text.includes('~~~'), 'Cannot encode empty or ambiguous notice')
  return '~~~text\n' + text + (text.endsWith('\n') ? '' : '\n') + '~~~'
}

function generate(root, records) {
  const parts = [
    '# Atoms Demo licenses and third-party notices',
    'This file accompanies the browser application and the Node.js server. Each dependency retains its own terms. Package metadata names the declared license. The full notices below also include bundled attributions.',
    'Regenerate with `node scripts/licenses.mjs` after a frozen pnpm installation.',
    '## Project license', block(read(root, 'LICENSE')),
  ]
  const headings = ['Direct production dependencies', 'Transitive production dependencies', 'Declarations reached through optional production peers']
  for (const [role, title] of headings.entries()) {
    const ids = [...records.keys()].filter(id => records.get(id).role === role).sort()
    if (!ids.length) continue
    parts.push('## ' + title + ' (' + ids.length + ')')
    for (const id of ids) {
      const { spdx, files } = records.get(id)
      parts.push('### ' + id + ' · ' + spdx)
      for (const [name, text] of files) parts.push('`' + name + '`', block(text))
    }
  }
  return parts.join('\n\n') + '\n'
}

try {
  const args = process.argv.slice(2)
  ensure(!args.length || (args.length === 1 && args[0] === '--check'), 'Usage: node scripts/licenses.mjs [--check]')
  const root = realpathSync('.')
  const records = inventory(root)
  const document = generate(root, records)
  ensure(realpathSync('web/public') === join(root, 'web/public'), 'Unexpected public directory')
  const target = lstatSync(output, { throwIfNoEntry:false })
  ensure(!target || (target.isFile() && target.nlink === 1), 'Unexpected linked output')
  if (args.length) {
    ensure(existsSync(output) && readFileSync(output, 'utf8') === document,
      'Notices missing or out of date. Run node scripts/licenses.mjs and review the result.')
  } else writeFileSync(output, document, 'utf8')
  console.log((args.length ? 'Verified ' : 'Generated ') + output + ' (' + records.size + ' packages)')
} catch (error) {
  console.error(error instanceof Review ? error.message : 'Cannot read or write license inputs (' + (error.code || 'invalid data') + ')')
  process.exitCode = 1
}
