import { readdirSync, readFileSync } from 'node:fs'
import { parseSync } from 'vite'
import { catalog } from '../core/tools/catalog'
import { APP } from '../shared/app'
import { blocks } from '../shared/doc'
import { FIELDS } from '../shared/fields'
import { APPS } from '../shared/host'
import { LANGUAGES } from '../shared/i18n'
import { SPEECH } from '../shared/models'
import { PROVIDERS } from '../shared/providers'
import { DAYS } from '../shared/routines'
import { NATIVE } from '../src/native'

const sources = ['src', 'core', 'shared'].flatMap((dir) => (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`))

/** Those shown inside the application. */
const DOCS = ['PRIVACY.md', 'docs/AYUDA.md', 'docs/TUTORIALES.md']
/** Not translated, in any language. */
const NAMES = new Set<string>(['ElevenLabs', 'paint', 'gmail', 'outlook', ...Object.values(LANGUAGES), ...Object.values(PROVIDERS).map((p) => p.label).filter((name) => !/[(]tu|Otro/.test(name))])

/** Every Spanish text that somebody can see, found in the code itself. */
export function allTexts(): Set<string> {
  const found = new Set<string>()
  const strings = (n: any): void => {
    if (n?.type === 'Literal' && typeof n.value === 'string') found.add(n.value)
    if (n?.type === 'ObjectExpression') n.properties.forEach((p: any) => strings(p.value))
  }
  const walk = (n: any): void => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(walk)
    if (n.type === 'TaggedTemplateExpression' && n.tag.name === 't') found.add(n.quasi.quasis.map((q: any, i: number) => (i ? `{${i - 1}}` : '') + q.value.cooked).join(''))
    if (n.type === 'CallExpression' && (n.callee.name === 'texts' || n.callee.name === 'tr')) strings(n.arguments[0])
    if (n.type === 'Property' && n.key.name === 'ask') strings(n.value)
    Object.values(n).forEach(walk)
  }
  for (const file of sources) walk(parseSync(file, readFileSync(file, 'utf8')).program)

  const all = () => true as never
  for (const tool of catalog(new Proxy({} as Parameters<typeof catalog>[0], { get: () => all }))) {
    found.add(tool.description)
    if (tool.missing) found.add(tool.missing)
    if (['phone_act', 'switch_routine', 'manage_skill'].includes(tool.name)) Object.values(tool.params).forEach((p) => p.enum?.forEach((e) => found.add(e)))
  }
  // The rest of the buttons, which say themselves aloud.
  for (const m of readFileSync('core/tools/catalog.ts', 'utf8').matchAll(/uiTool\('\w+', '[^']+', '([^']+)'/g)) found.add(m[1])
  for (const [title, fields] of Object.entries(FIELDS)) {
    found.add(title)
    for (const f of fields) {
      found.add(f.label)
      if (f.placeholder) found.add(f.placeholder)
      if (Array.isArray(f.options)) f.options.forEach(([, text]) => found.add(text))
    }
  }
  for (const m of readFileSync('src-tauri/cli/main.rs', 'utf8').matchAll(/\bt\("([^"]+)"/g)) found.add(m[1])
  for (const file of DOCS) for (const b of blocks(readFileSync(file, 'utf8'))) if (b.kind !== 'title') found.add(b.text)
  for (const p of Object.values(PROVIDERS)) found.add(p.help)
  for (const m of Object.values(SPEECH)) found.add(m.label)
  for (const text of [...APP.developers.map((d) => d.role), ...APPS, ...DAYS, ...NATIVE]) found.add(text)
  return new Set([...found].filter((text) => !NAMES.has(text) && !/^(\d+( × \d+)?|\d+K tokens|https?:.*|imap\..*)$/.test(text)))
}
