import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { language, locale, setLanguage, t, texts, tr } from '../shared/i18n'
import { fromNative, NATIVE } from '../src/native'
import { allTexts } from './texts'

afterEach(() => void setLanguage('es', 'es-ES'))

describe('idiomas', () => {
  it('traduce al leer, con los datos en su sitio', () => {
    const table = texts({ a: 'Cámara' })
    expect([t`Abrir ${'X'}`, table.a]).toEqual(['Abrir X', 'Cámara'])
    setLanguage('en', 'es-ES')
    expect([t`Abrir ${'X'}`, table.a, Object.values(table)[0]]).toEqual(['Open X', 'Camera', 'Camera'])
    expect(tr('Un texto sin traducir')).toBe('Un texto sin traducir')
  })

  it('sigue el idioma del ordenador si no se ha elegido otro', () => {
    expect([setLanguage('auto', 'en-US'), locale()]).toEqual(['en', 'en-US'])
    expect([setLanguage('auto', 'fr-FR'), locale()]).toEqual(['es', 'es-ES'])
    expect([setLanguage('eu', 'en-US'), locale(), language()]).toEqual(['eu', 'eu-ES', 'eu'])
  })

  const all = [...allTexts()]
  const holes = (text: string) => [...text.matchAll(/\{\d\}/g)].map(String).sort().join()
  it.each(['en', 'eu', 'gl', 'ca'])('%s lo traduce todo, sin sobrar ni perder datos', (id) => {
    const table = JSON.parse(readFileSync(`shared/i18n/${id}.json`, 'utf8')) as Record<string, string>
    expect(all.filter((text) => !table[text]), 'sin traducir').toEqual([])
    expect(Object.keys(table).filter((text) => !all.includes(text)), 'ya no se usan').toEqual([])
    expect(all.filter((text) => holes(text) !== holes(table[text])), 'con otros datos').toEqual([])
  })

  it('traduce lo que dice la parte nativa', () => {
    expect(fromNative('He abierto la carpeta Fotos.')).toBe('He abierto la carpeta Fotos.')
    setLanguage('en', 'en-GB')
    expect(fromNative('He abierto la carpeta Fotos.')).toBe('I have opened the folder Fotos.')
    expect(fromNative('Hay 2 coincidencias con «a». Dime cuál.\nC:\\a\nC:\\b')).toBe('There are 2 matches for “a”. Tell me which one.\nC:\\a\nC:\\b')
    expect(fromNative('Cualquier otra cosa')).toBe('Cualquier otra cosa')
  })

  it('conoce todos los mensajes de la parte nativa', () => {
    const known = new Set(NATIVE)
    const pieces = ['{0} «{1}».', 'No encuentro {0} con el nombre «{1}».', 'Carpeta de trabajo de los agentes', 'Programa para «{0}»'] // halves of others, and titles of system dialogs
    const missing = readdirSync('src-tauri/src').flatMap((file) => {
      const code = readFileSync(`src-tauri/src/${file}`, 'utf8').split('#[cfg(test)]')[0].replace(/^\s*\/\/.*$/gm, '').replace(/'"'/g, '')
      return [...code.matchAll(/"((?:[^"\\]|\\.)*)"/g)].flatMap(([, raw]) => {
        let n = 0
        const text = raw.split('\\n')[0].replace(/\{[^}]*\}/g, () => `{${n++}}`)
        return /^[«A-ZÁÉÍÓÚÑ{].* .*(\.|\{\d\})$/.test(text) && /[a-záéíóúñ]{3}/.test(text) && !known.has(text) && !pieces.includes(text) ? [`${file}: ${text}`] : []
      })
    })
    expect(missing).toEqual([])
  })
})
