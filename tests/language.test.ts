import { describe, expect, it } from 'vitest'
import { plain } from '../core/tools/outside'
import { parseCommand, repair } from '../shared/commands'
import { fold, sentences } from '../shared/text'
import { afterWake, isEcho, yesOrNo } from '../shared/wake'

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
  it('admite una palabra muy corta', () => {
    expect(afterWake('IA, abre ajustes', 'IA')).toBe('abre ajustes')
    expect(afterWake('La mesa', 'IA')).toBeNull()
  })
  it('distingue el eco de una orden', () => {
    expect(isEcho('la cámara está activada', 'Cámara activada. La cámara está operativa.')).toBe(true)
    expect(isEcho('para, abre la calculadora', 'Cámara activada.')).toBe(false)
  })
})

describe('respuesta a un permiso', () => {
  it.each(['Sí.', '¡Claro!', 'Sí, adelante', 'vale', 'De acuerdo', 'OK', 'Bai', "D’acord"])('«%s» es que sí', (text) => expect(yesOrNo(text)).toBe(true))
  it.each(['No.', 'no, gracias', 'Cancela', 'Déjalo', 'Claro que no', 'Vale, no', 'Sí… no, espera', 'OK, cancela', "Sure, don't", 'Bai, ez'])('«%s» es que no', (text) => expect(yesOrNo(text)).toBe(false))
  it.each(['¿Qué hora es?', 'Noche cerrada', 'Siempre', ''])('«%s» no contesta', (text) => expect(yesOrNo(text)).toBeNull())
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
    ['cierra el panel de memoria', 'close_panel', { panel: 'memoria' }],
    ['abre la carpeta personal', 'open_folder', { name: 'inicio' }],
    ['recuerda que el dentista es el martes', 'remember', { text: 'el dentista es el martes', category: 'personal' }],
    ['llámame Íñigo', 'set_name', { name: 'Íñigo' }],
    ['pregúntale a Claude Code cómo va el proyecto', 'delegate_to_agent', { agent: 'claude', task: 'cómo va el proyecto' }],
    ['pide a moltbot que resuma mis correos', 'delegate_to_agent', { agent: 'openclaw', task: 'resuma mis correos' }],
    ['busca en internet el tiempo en Bilbao', 'web_search', { query: 'el tiempo en Bilbao' }],
    ['Busca recetas de pan en Google', 'web_search', { query: 'recetas de pan' }],
    ['¿Tengo algún correo nuevo?', 'read_email', { which: 'nuevos' }],
    ['lee mi correo', 'read_email', { which: 'nuevos' }],
    ['busca correos de Marta', 'read_email', { which: 'ultimos', about: 'Marta' }],
    ['crea una imagen de un faro de noche', 'create_image', { prompt: 'un faro de noche' }],
    ['abre WhatsApp en el móvil', 'phone_act', { action: 'abrir', target: 'WhatsApp' }],
    ['toca Enviar en el teléfono', 'phone_act', { action: 'tocar', target: 'Enviar' }],
    ['desliza hacia arriba en el móvil', 'phone_act', { action: 'deslizar arriba' }],
    ['mira la pantalla del móvil', 'phone_look', {}],
    ['apaga el ordenador', 'power', { action: 'apagar' }], ['Reinicia mi PC', 'power', { action: 'reiniciar' }], ['suspende el equipo', 'power', { action: 'suspender' }],
    ['pon el ordenador a dormir', 'power', { action: 'suspender' }], ['bloquea la pantalla', 'power', { action: 'bloquear' }], ['cancela el apagado', 'power', { action: 'cancelar' }],
    ['apaga la cámara', 'camera_off', {}], ['reinicia el servidor', 'server', { action: 'reiniciar' }], ['para el servidor', 'server', { action: 'parar' }],
    ['cierra JARVIS', 'server', { action: 'cerrar' }], ['Apágate.', 'server', { action: 'cerrar todo' }],
    ['mira la pantalla', 'pc_look', {}], ['mira la ventana de Word', 'pc_look', { window: 'Word' }],
    ['pulsa Guardar', 'pc_act', { action: 'pulsar', target: 'Guardar' }], ['haz clic en el botón Aceptar', 'pc_act', { action: 'pulsar', target: 'Aceptar' }],
    ['pulsa la tecla Enter', 'pc_act', { action: 'tecla', target: 'Enter' }], ['pulsa Ctrl+S', 'pc_act', { action: 'tecla', target: 'Ctrl+S' }],
    ['teclea ¿Vienes?', 'pc_act', { action: 'escribir', target: '¿Vienes?' }], ['por favor, teclea Hola. Adiós.', 'pc_act', { action: 'escribir', target: 'Hola. Adiós.' }],
    ['escribe Hola, Ana en la ventana', 'pc_act', { action: 'escribir', target: 'Hola, Ana' }], ['baja la página', 'pc_act', { action: 'bajar' }],
    ['cierra todos los paneles', 'close_panels', {}],
    ['ayuda', 'open_panel', { panel: 'ayuda' }],
    ['abre el panel de seguridad', 'open_panel', { panel: 'seguridad' }],
    ['abre mi correo', 'open_app', { name: 'correo' }], ['Abre Gmail', 'open_app', { name: 'gmail' }],
    ['estado de Hermes', 'agent_info', { agent: 'hermes', what: 'estado' }],
  ])('%s', (text, tool, args) => expect(parseCommand(text)).toEqual({ tool, args }))
  it('entiende rutinas y recordatorios', () => {
    const made = (text: string) => (parseCommand(text) as { args: Record<string, string> } | null)?.args
    expect(made('todos los días a las 8 y media lee mi correo')).toEqual({ when: '08:30 diario', steps: 'lee mi correo' })
    expect(made('De lunes a viernes a las 7:15, abre el navegador')).toEqual({ when: '07:15 de lunes a viernes', steps: 'abre el navegador' })
    expect(made('cada 30 minutos dime la hora')).toEqual({ when: 'cada 30 minutos', steps: 'dime la hora' })
    expect(made('recuérdame llamar a Ana a las cinco de la tarde')).toEqual({ when: '17:00', steps: 'di Te recuerdo: llamar a Ana' })
    // Only today can be asked this way: another day must not end up being today.
    for (const other of ['llamar a Ana mañana a las 10', 'mañana llamar a Ana a las 17:00', 'que el lunes llame a Ana a las 5', 'llamar mañana a Ana a las 17:00', 'a las 5 mañana llamar a Ana']) expect(made(`recuérdame ${other}`)).toBeUndefined()
    expect(parseCommand('Buenos días.', [], ['Buenos días'])).toEqual({ tool: 'run_routine', args: { name: 'Buenos días' } })
    expect(parseCommand('rutina de cine')).toEqual({ tool: 'run_routine', args: { name: 'cine' } })
  })
  it('pregunta lo que falta', () => expect(parseCommand('busca un archivo')).toMatchObject({ prefix: 'busca un archivo llamado ' }))
  it('un programa instalado se abre y se cierra por su nombre, sin quitar el sitio a una orden', () => {
    const say = (text: string) => parseCommand(text, [], [], ['Visual Studio Code', 'Cámara', 'Paint', 'Los Sims 4', 'osu!', '고'])
    expect(say('abre el programa visual studio code')).toEqual({ tool: 'open_app', args: { name: 'Visual Studio Code' } })
    expect(say('Cierra Visual Studio Code')).toEqual({ tool: 'window', args: { action: 'close', title: 'Visual Studio Code' } })
    expect(say('abre la cámara')).toEqual({ tool: 'camera_on', args: {} })
    expect(say('abre paint')).toEqual({ tool: 'open_app', args: { name: 'paint' } })
    for (const text of ['abre Los Sims 4.', 'abre el programa los sims 4', 'por favor, abre Los Sims 4']) expect(say(text)).toEqual({ tool: 'open_app', args: { name: 'Los Sims 4' } })
    expect(say('¡Abre osu!')).toEqual({ tool: 'open_app', args: { name: 'osu!' } })
    expect(say('cierra osu!')).toEqual({ tool: 'window', args: { action: 'close', title: 'osu!' } })
    expect(say('abre 가')).toBeNull()
    expect(say('abre otra cosa')).toBeNull()
  })
  it('conoce las aplicaciones del usuario', () => expect(parseCommand('abre Spotify', ['spotify'])).toEqual({ tool: 'open_app', args: { name: 'spotify' } }))
  it.each(['¿Quién fue Ada Lovelace?', 'abre la mente', 'cuéntame un chiste', 'la cámara de los lores', 'cierra el panel de los sueños', 'escribe un poema', 'apaga la luz', 'bloquea a Juan'])('deja «%s» para la IA', (t) => expect(parseCommand(t)).toBeNull())
})

describe('órdenes mal oídas', () => {
  it.each([
    ['mi ni misa la ventana.', 'minimiza la ventana'], ['abre justes', 'abre ajustes'], ['¿Avare a el panel de memoria?', 'abre el panel de memoria'], ['Acti va cámara', 'Acti va cámara'], ['desactiba la camera', 'desactiva la camara'],
  ])('%s', (heard, order) => expect(parseCommand(repair(heard))).toEqual(parseCommand(order.replace('Acti va', 'activa'))))
  it.each(['¿Quién fue Ada Lovelace?', 'activa', 'la cámara', 'cuéntame algo de ventanas', 'no minimiza la ventana', 'apaga el orden', 'reinicia el ordenado'])('no toca «%s»', (t) => expect(repair(t)).toBe(t))
})

it('fold conserva la longitud', () => {
  const text = 'Ñandú ÉPICO 😀 ü'
  expect(fold(text)).toHaveLength(text.normalize('NFC').length)
})
it('prepara el texto para leerlo en voz alta', () => {
  expect(sentences('**Hola.** Mira [esto](https://a.b).\n- Uno\n```js\nx\n```')).toEqual(['Hola.', 'Mira esto.', 'Uno'])
  expect(sentences('-5 grados')).toEqual(['-5 grados'])
  expect(plain('<style>a{}</style ><p>Hola,&nbsp;<b>Ana</b></p><script>x').trim().replace(/\s+/g, ' ')).toBe('Hola, Ana')
  const began = performance.now()
  for (const bad of ['<', '<style>', '<a']) plain(bad.repeat(100_000))
  expect(sentences('['.repeat(200_000))).toEqual([])
  expect(performance.now() - began).toBeLessThan(1000) // it took minutes
  expect(repair('Teclea hola.')).toBe('Teclea hola') // the full stop is Whisper's
  expect(repair('Por favor, teclea hola.')).toBe('Por favor, teclea hola')
  expect(parseCommand('teclea buenos días', [], ['Teclea buenos días'])).toMatchObject({ tool: 'run_routine' })
  const long = sentences('palabra '.repeat(400))
  expect(long.every((s) => s.length <= 1000 && /^palabra.*palabra$/.test(s))).toBe(true)
  expect(long.join(' ')).toBe('palabra '.repeat(400).trim())
})
