/** Lower-cases and strips accents keeping the length, so matches can be cut from the original text. */
export const fold = (text: string): string =>
  Array.from(text.normalize('NFC'), (c) => {
    const bare = c.normalize('NFD').replace(/\p{M}/gu, '')
    return (bare.length === c.length ? bare : c).toLowerCase() // a syllable of Korean also comes apart, but into letters
  }).join('')

/** Splits a reply into speakable sentences of 1000 characters at most, without Markdown, links or code. */
export function sentences(text: string): string[] {
  const clean = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^[\]]+)\]\([^)[]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'enlace')
    .replace(/[*_`#>|]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
  return clean
    .split(/(?<=[.!?…:])\s+|\n+/)
    .map((s) => s.replace(/^(?:\s+|-\s+|•)+/, '').trim())
    .flatMap((s) => s.match(/.{1,1000}(?=\s|$)|.{1,1000}/g) ?? [])
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s))
}

/** Edits needed to turn one text into the other. */
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}
