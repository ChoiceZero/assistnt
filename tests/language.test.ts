import { describe, expect, it } from 'vitest'
import { parseCommand, repair } from '../shared/commands'
import { fold, sentences } from '../shared/text'
import { afterWake, isEcho } from '../shared/wake'

describe('palabra de activación', () => {
  it.each([
    ['JARVIS, activa cámara.', 'activa cámara.'],
    ['Yarvis abre la calculadora', 'abre la calculadora'],
    ['Oye Harvis, ¿qué hora es?', '¿qué hora es?'],
    ['Carbis abre ajustes', 'abre ajustes'],
    ['Járbis.', ''],
    ['Ya, Rubis, ¿qué ves?', '¿qué ves?'],
  ])('%s', (heard, rest) => expect(afterWake(heard, 'jarvis')).toBe(rest))
  it.each(['Hoy he comido lentejas', 'El jardín está seco', 'Ya, vives bien', 'Los servicios no van', 'Hoy vino a verme Jarvis', ''])('ignora «%s»', (t) => expect(afterWake(t, 'jarvis')).toBeNull())
  it('admite otra palabra', () => expect(afterWake('Viernes, apaga la cámara', 'viernes')).toBe('apaga la cámara'))
  it('distingue el eco de una orden', () => {
    expect(isEcho('la cámara está activada', 'Cámara activada. La cámara está operativa.')).toBe(true)
    expect(isEcho('para, abre la calculadora', 'Cámara activada.')).toBe(false)
  })
})

describe('órdenes directas', () => {
  it.each([
    ['Activa cámara.', 'camera_on', {}],
    ['desactiva la cámara', 'camera_off', {}],
    ['Activa reconocimiento de manos', 'hands_on', {}],
    ['desactiva reconocimiento de manos', 'hands_off', {}],
    ['estado de la cámara', 'camera_status', {}],
    ['¿Qué ves?', 'describe_view', {}],
    ['abre la calculadora', 'open_app', { name: 'calculadora' }],
    ['Abre el explorador de archivos', 'open_app', { name: 'explorador' }],
    ['abre ajustes', 'open_app', { name: 'ajustes' }],
    ['abre el navegador', 'open_app', { name: 'navegador' }],
    ['abre descargas', 'open_folder', { name: 'descargas' }],
    ['abre la carpeta Año 2026', 'open_folder', { name: 'Año 2026' }],
    ['minimiza la ventana', 'window', { action: 'minimize' }],
    ['cambia de ventana', 'window', { action: 'switch' }],
    ['cambia a la ventana de Edge', 'window', { action: 'switch', title: 'Edge' }],
    ['crea una carpeta llamada Proyectos', 'create_folder', { name: 'Proyectos' }],
    ['Crea una carpeta llamada Diseño en documentos.', 'create_folder', { name: 'Diseño', parent: 'documentos' }],
    ['busca un archivo llamado trabajo', 'search_files', { query: 'trabajo' }],
    ['¿Qué tiempo hace dentro de mi ordenador?', 'system_info', {}],
    ['modo privacidad', 'set_mode', { mode: 'privacidad' }],
    ['activa el modo holográfico', 'set_mode', { mode: 'holografico' }],
    ['abre el panel de memoria', 'open_panel', { panel: 'memoria' }],
    ['cierra el panel', 'close_panel', {}],
    ['recuerda que el dentista es el martes', 'remember', { text: 'el dentista es el martes', category: 'personal' }],
    ['llámame Íñigo', 'set_name', { name: 'Íñigo' }],
    ['pregúntale a Claude Code cómo va el proyecto', 'delegate_to_agent', { agent: 'claude', task: 'cómo va el proyecto' }],
    ['pide a moltbot que resuma mis correos', 'delegate_to_agent', { agent: 'openclaw', task: 'resuma mis correos' }],
    ['estado de Hermes', 'agent_info', { agent: 'hermes', what: 'estado' }],
  ])('%s', (text, tool, args) => expect(parseCommand(text)).toEqual({ tool, args }))
  it('pregunta lo que falta', () => expect(parseCommand('busca un archivo')).toMatchObject({ prefix: 'busca un archivo llamado ' }))
  it('conoce las aplicaciones del usuario', () => expect(parseCommand('abre Spotify', ['spotify'])).toEqual({ tool: 'open_app', args: { name: 'spotify' } }))
  it.each(['¿Quién fue Ada Lovelace?', 'abre la mente', 'cuéntame un chiste', 'la cámara de los lores'])('deja «%s» para la IA', (t) => expect(parseCommand(t)).toBeNull())
})

describe('órdenes mal oídas', () => {
  it.each([
    ['mi ni misa la ventana.', 'minimiza la ventana'], ['abre justes', 'abre ajustes'], ['¿Avare a el panel de memoria?', 'abre el panel de memoria'], ['Acti va cámara', 'Acti va cámara'], ['desactiba la camera', 'desactiva la camara'],
  ])('%s', (heard, order) => expect(parseCommand(repair(heard))).toEqual(parseCommand(order.replace('Acti va', 'activa'))))
  it.each(['¿Quién fue Ada Lovelace?', 'activa', 'la cámara', 'cuéntame algo de ventanas'])('no toca «%s»', (t) => expect(repair(t)).toBe(t))
})

it('fold conserva la longitud', () => {
  const text = 'Ñandú ÉPICO 😀 ü'
  expect(fold(text)).toHaveLength(text.normalize('NFC').length)
})
it('prepara el texto para leerlo en voz alta', () => {
  expect(sentences('**Hola.** Mira [esto](https://a.b).\n- Uno\n```js\nx\n```')).toEqual(['Hola.', 'Mira esto.', 'Uno'])
})
