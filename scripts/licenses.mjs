// Last step of the build: one file with the licence texts of everything that is shipped, for the application and
// for the container. Vite has already written those of the JavaScript libraries.
import { execFileSync } from 'node:child_process'
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const root = join(import.meta.dirname, '..')
const read = (file) => readFileSync(join(root, file), 'utf8')

/** Crates that end up in the program: neither those that only build it nor those of the tests. */
function rust() {
  const target = process.env.TAURI_ENV_TARGET_TRIPLE
  let meta
  try {
    meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--manifest-path', join(root, 'src-tauri/Cargo.toml'), ...(target ? ['--filter-platform', target] : [])], { encoding: 'utf8', maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'inherit'] }))
  } catch (e) {
    // The installer is always built with cargo. Without it (tests of the interface) there is nothing to ship.
    if (e.code !== 'ENOENT' || target) throw e
    console.warn('Sin cargo: faltan las licencias de las bibliotecas de Rust.')
    return 'Compilado sin Rust: esta copia no incluye bibliotecas de Rust.\n'
  }
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]))
  const shipped = new Set()
  const walk = (id) => {
    if (shipped.has(id)) return
    shipped.add(id)
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) walk(d.pkg)
  }
  walk(meta.resolve.root)
  shipped.delete(meta.resolve.root)
  /** The same text is printed once, under every crate that uses it. */
  const byText = new Map()
  for (const p of meta.packages.filter((p) => shipped.has(p.id))) {
    const dir = dirname(p.manifest_path)
    const files = readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile() && /^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(f.name))
    const texts = files.map((f) => readFileSync(join(dir, f.name), 'utf8').replace(/\r/g, '').trim())
    if (!texts.length) texts.push(`${p.license ?? 'Sin indicar'}. El paquete no trae el texto; está en ${p.repository ?? `https://crates.io/crates/${p.name}`}`)
    for (const text of texts) byText.set(text, [...(byText.get(text) ?? []), `${p.name} ${p.version} (${p.license})`])
  }
  return [...byText].map(([text, names]) => `### ${names.join(', ')}\n\n${text}\n`).join('\n')
}

const all = [
  read('THIRD_PARTY.md'),
  '# Bibliotecas de JavaScript de la interfaz', read('out/web/licencias.md'),
  '# Bibliotecas de JavaScript del contenedor', read('infra/licencias.md'),
  '# Bibliotecas de Rust', rust(),
].join('\n\n')
for (const file of ['out/web/licencias.md', 'infra/licencias.md']) writeFileSync(join(root, file), all)
copyFileSync(join(root, 'LICENSE'), join(root, 'out/web/licencia.txt'))
