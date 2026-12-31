import { distance, fold } from './text'

/** Collapses the spellings Whisper produces for the same Spanish sound: Yarvis, Harvis, Járbis... */
const sound = (word: string) =>
  fold(word)
    .replace(/[^a-z0-9]/g, '')
    .replace(/^(ch|ll|sh|dj|[jyhgx])/, 'y')
    .replace(/v/g, 'b')
    .replace(/z|c(?=[ei])/g, 's')
    .replace(/h/g, '')

/** Looks for the wake word among the first three words. Returns the rest of the phrase, or null. */
export function afterWake(text: string, wakeWord: string): string | null {
  const target = sound(wakeWord)
  if (!target) return null
  const words = [...text.matchAll(/[\p{L}\p{N}]+/gu)].slice(0, 3)
  const matches = (heard: string) => heard === target || (heard.length > 2 && target.length > 4 && distance(heard, target) <= 1)
  for (const [i, w] of words.entries()) {
    // Whisper sometimes splits the name: "Ya, Rubis".
    const next = words[i + 1]
    const end = matches(sound(w[0])) ? w : next && matches(sound(w[0] + next[0])) ? next : undefined
    if (end) return text.slice(end.index + end[0].length).replace(/^[\s,.;:!?¡…-]+/, '').trim()
  }
  return null
}

/** True when what was heard is mostly what JARVIS is saying: the speakers leaking into the microphone. */
export function isEcho(heard: string, spoken: string): boolean {
  const words = (t: string) => fold(t).match(/[a-z0-9]{3,}/g) ?? []
  const said = new Set(words(spoken))
  const got = words(heard)
  return got.length > 0 && got.filter((w) => said.has(w)).length / got.length > 0.6
}

const YES = /^\W*(si|claro|adelante|confirmo|hazlo|vale|de acuerdo|yes|yeah|ok|okay|sure|go ahead|do it|bai|aurrera|ados|sim|adiante|d'acord|endavant)\b/
const NO = "(no|non|not|nunca|never|don't|ez|cancela|cancel|dejalo|deixao|utzi|espera|wait|stop)\\b"
const REFUSES = new RegExp(`^\\W*${NO}`)
const DENIES = new RegExp(`\\b${NO}`)
/** What was said to a question that asks for permission, or null if it does not answer it. A yes that takes itself back, as in «claro que no», is a no. */
export function yesOrNo(said: string): boolean | null {
  const text = fold(said).replaceAll('’', "'")
  return YES.test(text) ? !DENIES.test(text) : REFUSES.test(text) ? false : null
}
