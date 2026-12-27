/** Positive when `a` is newer. By numbers, not as text, and 2026.12.2-nightly.1 comes before 2026.12.2. */
export function compare(a: string, b: string): number {
  const parts = (v: string) => {
    const [main, pre] = v.replace(/^v/, '').split('+')[0].split(/-(.*)/)
    return { main: main.split('.').map(Number), pre: pre ? pre.split('.') : null }
  }
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if ((x.main[i] ?? 0) !== (y.main[i] ?? 0)) return (x.main[i] ?? 0) - (y.main[i] ?? 0)
  if (!x.pre || !y.pre) return Number(!x.pre) - Number(!y.pre)
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]]
    if (p === q) continue
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1
    const [n, m] = [Number(p), Number(q)]
    if (Number.isNaN(n) || Number.isNaN(m)) return Number.isNaN(n) && Number.isNaN(m) ? (p < q ? -1 : 1) : Number.isNaN(n) ? 1 : -1
    return n - m
  }
  return 0
}
