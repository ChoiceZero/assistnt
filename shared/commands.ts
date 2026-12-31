import { clock, TIME } from './routines'
import { distance, fold } from './text'
import { MODES, PANELS } from './types'

/** Orders understood without any AI, so the camera, panels and desktop work with Ollama stopped. */
export type Command =
  | { tool: string; args: Record<string, string> }
  /** Something is missing: ask, then prepend `prefix` to the answer. */
  | { ask: string; prefix: string }

export const APP_ALIASES: Record<string, string> = {
  calculadora: 'calculadora',
  'explorador de archivos': 'explorador', explorador: 'explorador',
  ajustes: 'ajustes', configuracion: 'ajustes', 'configuracion de windows': 'ajustes', 'ajustes de windows': 'ajustes',
  navegador: 'navegador', 'navegador web': 'navegador', internet: 'navegador',
  correo: 'correo', 'correo electronico': 'correo', email: 'correo', gmail: 'gmail', outlook: 'outlook',
  'bloc de notas': 'bloc de notas', notas: 'bloc de notas',
  paint: 'paint', 'administrador de tareas': 'administrador de tareas', recortes: 'recortes',
}
export const FOLDER_ALIASES: Record<string, string> = {
  descargas: 'descargas', documentos: 'documentos', escritorio: 'escritorio', imagenes: 'imagenes', fotos: 'imagenes',
  musica: 'musica', videos: 'videos', inicio: 'inicio', 'carpeta personal': 'inicio',
}
export const AGENT_ALIASES: Record<string, string> = {
  claude: 'claude', 'claude code': 'claude', codex: 'codex', opencode: 'opencode', 'open code': 'opencode', gemini: 'gemini',
  copilot: 'copilot', aider: 'aider', grok: 'grok', hermes: 'hermes',
  openclaw: 'openclaw', 'open claw': 'openclaw', moltbot: 'openclaw', 'molt bot': 'openclaw', clawdbot: 'openclaw',
  t3: 't3', 't3 code': 't3', t3code: 't3',
}
const longestFirst = (o: object) => Object.keys(o).sort((a, b) => b.length - a.length).join('|')
const panels = Object.fromEntries(Object.entries(PANELS).map(([id, label]) => [fold(label), id]))
const panelOf = (name: string) => (name in PANELS ? name : panels[name])

type Rule = [RegExp, (m: string[]) => Command | null]
const cmd = (tool: string, args: Record<string, string> = {}): Command => ({ tool, args })
const on = '(?:activa|enciende|abre|inicia|conecta)'
const off = '(?:desactiva|apaga|cierra|deten|desconecta)'

const DAY = '(?:manana|pasado|lunes|martes|miercoles|jueves|viernes|sabado|domingo)'
const OTHER_DAY = new RegExp(`^(?:di te recuerdo: )?(?:para )?(?:el )?${DAY}\\b|\\b${DAY}$`)

/** An order for later. Without days it is only once, so the hour is the next one. Other days need the panel. */
const at = (hour: string, days: string, steps: string): Command | null => {
  if (!days && OTHER_DAY.test(fold(steps))) return null
  const time = clock(hour, days ? undefined : new Date())
  return time ? cmd('create_routine', { when: `${time} ${days}`.trim(), steps }) : null
}

const computer = '(?:el |mi |este )?(?:ordenador|pc|equipo)'
const phone = '(?:en|de|del) (?:el |mi )?(?:telefono|movil)'

/** Patterns run on folded text; captured groups come from the original, accents included. */
const rules: Rule[] = [
  [new RegExp(`^${on} (?:la )?(?:camara|webcam)$`), () => cmd('camera_on')],
  [new RegExp(`^${off} (?:la )?(?:camara|webcam)$`), () => cmd('camera_off')],
  [new RegExp(`^${on} (?:el )?(?:reconocimiento de (?:manos|gestos)|los gestos)$`), () => cmd('hands_on')],
  [new RegExp(`^${off} (?:el )?(?:reconocimiento de (?:manos|gestos)|los gestos)$`), () => cmd('hands_off')],
  [/^(?:cual es el )?estado de la camara$/, () => cmd('camera_status')],
  [/^que (?:ves|estas viendo)$/, () => cmd('describe_view')],

  [new RegExp(`^(?:pon(?:te)?|activa|cambia|entra|pasa)? ?(?:al?|en|el)? ?modo (${Object.keys(MODES).join('|')})$`), (m) => cmd('set_mode', { mode: fold(m[1]) })],

  [/^(?:abre|muestra|ensena)(?:me)? (?:el )?panel (?:de )?(?:la )?(.+)$/, (m) => (panelOf(fold(m[1])) ? cmd('open_panel', { panel: panelOf(fold(m[1])) }) : null)],
  [/^(?:abre |muestra |necesito )?(?:la )?ayuda$/, () => cmd('open_panel', { panel: 'ayuda' })],
  [/^(?:cierra|oculta|quita) (?:todos )?(?:los )?paneles$/, () => cmd('close_panels')],
  [/^cierra (?:el )?panel(?: (?:de )?(?:la )?(.+))?$/, (m) => (!m[1] ? cmd('close_panel') : panelOf(fold(m[1])) ? cmd('close_panel', { panel: panelOf(fold(m[1])) }) : null)],

  [/^(?:como esta|estado de|informacion de|informacion sobre) (?:mi |el |la )?(?:ordenador|sistema|pc|equipo)$/, () => cmd('system_info')],
  [/^que (?:tiempo|temperatura) hace (?:dentro de|en) (?:mi |el )?(?:ordenador|pc|equipo)$/, () => cmd('system_info')],
  [new RegExp(`^(bloquea|suspende|hiberna|reinicia|apaga) ${computer}$`), (m) => cmd('power', { action: `${fold(m[1])}r` })],
  [new RegExp(`^(?:duerme ${computer}|pon ${computer} (?:a dormir|en suspension))$`), () => cmd('power', { action: 'suspender' })],
  [/^bloquea la (?:pantalla|sesion)$/, () => cmd('power', { action: 'bloquear' })],
  [/^cierra (?:la |mi )?sesion(?: de windows)?$/, () => cmd('power', { action: 'cerrar sesion' })],
  [/^cancela(?: (?:el |la )?(?:apagado|reinicio|suspension|hibernacion|cierre de sesion))?$/, () => cmd('power', { action: 'cancelar' })],
  [/^reinicia(?:te| el servidor| jarvis)$/, () => cmd('server', { action: 'reiniciar' })],
  [new RegExp(`^(?:para|${off}) el servidor$`), () => cmd('server', { action: 'parar' })],
  [/^(?:cierra|sal de) jarvis$/, () => cmd('server', { action: 'cerrar' })],
  [/^(?:apagate|apaga jarvis|cierra jarvis (?:del todo|por completo))$/, () => cmd('server', { action: 'cerrar todo' })],

  [/^(?:que hora es|que (?:dia|fecha) es(?: hoy)?|dime la hora)$/, () => cmd('datetime')],

  [new RegExp(`^abre (?:la aplicacion |el |la )?(.+?) ${phone}$`), (m) => cmd('phone_act', { action: 'abrir', target: m[1] })],
  [new RegExp(`^(?:toca|pulsa) (?:en |el boton |el |la )?(.+?) ${phone}$`), (m) => cmd('phone_act', { action: 'tocar', target: m[1] })],
  [new RegExp(`^escribe (.+?) ${phone}$`), (m) => cmd('phone_act', { action: 'escribir', target: m[1] })],
  [new RegExp(`^desliza (?:hacia |a )?(?:la )?(arriba|abajo|izquierda|derecha) ${phone}$`), (m) => cmd('phone_act', { action: `deslizar ${fold(m[1])}` })],
  [new RegExp(`^(?:vuelve )?atras ${phone}$`), () => cmd('phone_act', { action: 'atras' })],
  [new RegExp(`^(?:ve |vuelve )?(?:al )?inicio ${phone}$`), () => cmd('phone_act', { action: 'inicio' })],
  [/^(?:mira|que hay en|que se ve en) (?:la pantalla de(?:l| mi) |el |mi )?(?:telefono|movil)$/, () => cmd('phone_look')],

  [/^(?:lee|mira|que hay en|que se ve en) (?:la |mi )?pantalla(?: del ordenador)?$/, () => cmd('pc_look')],
  [/^(?:mira|lee) la ventana (?:de |del )?(.+)$/, (m) => cmd('pc_look', { window: m[1] })],
  [/^pulsa (?:las? )?teclas? (.+)$/, (m) => cmd('pc_act', { action: 'tecla', target: m[1] })],
  [/^pulsa ((?:(?:ctrl|control|alt|mayus|shift) ?\+ ?)+\S+)$/, (m) => cmd('pc_act', { action: 'tecla', target: m[1] })],
  [/^haz doble clic en (?:el |la )?(.+)$/, (m) => cmd('pc_act', { action: 'doble clic', target: m[1] })],
  [/^haz clic derecho en (?:el |la )?(.+)$/, (m) => cmd('pc_act', { action: 'clic derecho', target: m[1] })],
  [/^(?:pulsa|haz clic|pincha) (?:en )?(?:el boton |el enlace |la pestana |la casilla |el |la )?(?:de )?(.+)$/, (m) => cmd('pc_act', { action: 'pulsar', target: m[1] })],
  // «Escribe un poema» is for the model: only with the place it is an order.
  [/^(?:escribe (.+?) (?:aqui|en (?:el |mi )?(?:ordenador|pc)|en la ventana))$/, (m) => cmd('pc_act', { action: 'escribir', target: m[1] })],
  [/^(sube|baja) (?:por )?(?:la )?(?:pagina|ventana)$/, (m) => cmd('pc_act', { action: fold(m[1]) === 'sube' ? 'subir' : 'bajar' })],

  [/^(?:busca|buscame|mira) (?:en )?(?:internet|google|la web|la red)$/, () => ({ ask: '¿Qué quieres que busque?', prefix: 'busca en internet ' })],
  [/^(?:busca|buscame|mira) (?:en )?(?:internet|google|la web|la red) (.+)$/, (m) => cmd('web_search', { query: m[1] })],
  [/^(?:busca|buscame) (.+?) en (?:internet|google|la web|la red)$/, (m) => cmd('web_search', { query: m[1] })],
  [/^(?:lee(?:me)?|mira|revisa) (?:mis? |los |el )?(?:correos?|emails?)(?: nuevos?| sin leer)?$/, () => cmd('read_email', { which: 'nuevos' })],
  [/^(?:tengo|hay) (?:algun |algo de )?(?:correos?|emails?)(?: nuevos?| sin leer)?$/, () => cmd('read_email', { which: 'nuevos' })],
  [/^(?:lee(?:me)?|mira) (?:mis |los )?ultimos (?:correos|emails)$/, () => cmd('read_email', { which: 'ultimos' })],
  [/^(?:busca|lee(?:me)?) (?:el |los )?(?:correos?|emails?) (?:de|sobre) (.+)$/, (m) => cmd('read_email', { which: 'ultimos', about: m[1] })],
  [/^(?:crea|genera|dibuja|haz)(?:me)? (?:una )?(?:imagen|foto|ilustracion)$/, () => ({ ask: '¿Qué quieres que aparezca en la imagen?', prefix: 'crea una imagen de ' })],
  [/^(?:crea|genera|dibuja|haz)(?:me)? una (?:imagen|foto|ilustracion) (?:de |con |que muestre )?(.+)$/, (m) => cmd('create_image', { prompt: m[1] })],

  [new RegExp(`^abre (?:el |la |los |las |mis? )?(${longestFirst(FOLDER_ALIASES)})$`), (m) => cmd('open_folder', { name: FOLDER_ALIASES[fold(m[1])] })],
  [/^abre (?:la |mi )?carpeta (?:de |llamada )?(.+)$/, (m) => cmd('open_folder', { name: m[1] })],
  [/^abre (?:el |mi )?(?:archivo|fichero|documento) (?:llamado )?(.+)$/, (m) => cmd('open_file', { name: m[1] })],
  [new RegExp(`^abre (?:el |la |los |las |mi )?(${longestFirst(APP_ALIASES)})$`), (m) => cmd('open_app', { name: APP_ALIASES[fold(m[1])] })],

  [/^crea (?:una |la )?(?:nueva )?carpeta$/, () => ({ ask: '¿Qué nombre le pongo a la carpeta?', prefix: 'crea una carpeta llamada ' })],
  [/^crea (?:una |la )?(?:nueva )?carpeta (?:llamada |que se llame |con (?:el )?nombre )?(.+?)(?: en (?:el |la |los |las |mis? )?(escritorio|documentos|descargas|imagenes|musica|videos))?$/,
    (m) => cmd('create_folder', m[2] ? { name: m[1], parent: fold(m[2]) } : { name: m[1] })],
  [/^busca (?:un |el )?(?:archivo|fichero|documento)$/, () => ({ ask: '¿Cómo se llama el archivo?', prefix: 'busca un archivo llamado ' })],
  [/^busca(?:me)? (?:un |el |los )?(?:archivos?|ficheros?|documentos?) (?:llamados? |que se llamen? |con (?:el )?nombre |de )?(.+)$/, (m) => cmd('search_files', { query: m[1] })],

  [/^(?:lista (?:los |las )?|muestra (?:los |las )?|que )(?:programas|aplicaciones)(?: (?:hay|tengo))?(?: instalad[oa]s)?$/, () => cmd('manage_apps', { action: 'listar' })],
  [/^(?:lista|muestra|que) (?:las )?ventanas(?: (?:hay )?abiertas)?$/, () => cmd('window', { action: 'list' })],
  [/^minimiza (?:la |esta )?ventana(?: (?:de |del )?(.+))?$/, (m) => cmd('window', m[1] ? { action: 'minimize', title: m[1] } : { action: 'minimize' })],
  [/^maximiza (?:la |esta )?ventana(?: (?:de |del )?(.+))?$/, (m) => cmd('window', m[1] ? { action: 'maximize', title: m[1] } : { action: 'maximize' })],
  [/^cierra (?:la |esta )?ventana(?: (?:de |del )?(.+))?$/, (m) => cmd('window', m[1] ? { action: 'close', title: m[1] } : { action: 'close' })],
  [/^cambia de ventana$/, () => cmd('window', { action: 'switch' })],
  [/^cambia a (?:la ventana (?:de |del )?)?(.+)$/, (m) => cmd('window', { action: 'switch', title: m[1] })],

  [/^llamame (.+)$/, (m) => cmd('set_name', { name: m[1] })],
  [/^(?:anade|apunta|crea|agrega) (?:una |la )?tarea:? (?:de )?(.+)$/, (m) => cmd('task_add', { text: m[1] })],
  [/^(?:que tareas tengo|(?:mis |lista de )?tareas pendientes|lista (?:mis )?tareas)(?: pendientes)?$/, () => cmd('task_list')],
  [/^(?:completa|termina|marca) (?:la )?tarea (?:de )?(.+?)(?: como (?:hecha|completada|terminada))?$/, (m) => cmd('task_done', { text: m[1] })],
  [/^(?:que rutinas tengo|(?:mis |lista de |lista mis )?rutinas)$/, () => cmd('list_routines')],
  [/^(?:pausa|desactiva) (?:la )?rutina (?:de |llamada )?(.+)$/, (m) => cmd('switch_routine', { name: m[1], state: 'pausada' })],
  [/^(?:reanuda|activa) (?:la )?rutina (?:de |llamada )?(.+)$/, (m) => cmd('switch_routine', { name: m[1], state: 'activa' })],
  [/^(?:(?:ejecuta|inicia|lanza|empieza|haz) )?(?:la |mi )?rutina (?:de |llamada )?(.+)$/, (m) => cmd('run_routine', { name: m[1] })],
  [new RegExp(`^(?:todos los dias|cada dia) a las? (${TIME}),? (.+)$`), (m) => at(m[1], 'diario', m[2])],
  [new RegExp(`^(?:de lunes a viernes|entre semana) a las? (${TIME}),? (.+)$`), (m) => at(m[1], 'de lunes a viernes', m[2])],
  [/^cada (\d+) (minutos|horas),? (.+)$/, (m) => cmd('create_routine', { when: `cada ${m[1]} ${m[2]}`, steps: m[3] })],
  [new RegExp(`^recuerdame a las? (${TIME}),? (?:que )?(.+)$`), (m) => at(m[1], '', `di Te recuerdo: ${m[2]}`)],
  [new RegExp(`^recuerdame (?:que )?(.+?) a las? (${TIME})$`), (m) => (new RegExp(`\\b${DAY}\\b`).test(fold(m[1])) ? null : at(m[2], '', `di Te recuerdo: ${m[1]}`))],
  [new RegExp(`^a las? (${TIME}),? (.+)$`), (m) => at(m[1], '', m[2])],

  [/^(?:recuerda|guarda|memoriza) que (.+)$/, (m) => cmd('remember', { text: m[1], category: 'personal' })],
  [/^(?:olvida|borra de tu memoria) (?:que |lo de )?(.+)$/, (m) => cmd('forget', { query: m[1] })],
  [/^que (?:recuerdas|sabes)(?: (?:de|sobre) (.+))?$/, (m) => cmd('recall', m[1] && !/^mi$/i.test(m[1]) ? { query: m[1] } : {})],

  [/^(?:empieza |abre |inicia |crea )?(?:una )?(?:nueva conversacion|conversacion nueva)$/, () => cmd('new_thread')],
  [/^(?:empieza|empecemos|empezamos) de nuevo$/, () => cmd('new_thread')],
  [/^(?:que |lista las |muestra las |mis )?conversaciones(?: (?:tengo|tenemos|anteriores|guardadas))?$/, () => cmd('list_threads')],
  [/^(?:abre|sigue con|vuelve a|retoma) la conversacion (?:de|del|sobre) (.+)$/, (m) => cmd('open_thread', { about: m[1] })],
  [/^(?:guarda|conserva) (?:esta|la) conversacion$/, () => cmd('keep_thread')],

  [/^(?:(?:que|mis|lista los|muestra los) )?hilos (?:tengo |hay )?(?:de|en) t3(?: ?code)?$/, () => cmd('t3_threads')],
  [/^(?:cual es el )?estado de t3(?: ?code)?$/, () => cmd('t3_threads')],
  [/^(?:como va|lee|mira) el hilo (?:de |sobre )?(.+) (?:de|en) t3(?: ?code)?$/, (m) => cmd('t3_threads', { title: m[1] })],
  [/^(?:di|escribe|responde|contesta)(?:le)? (?:al|en el) hilo (?:de |sobre )?(.+?) (?:de|en) t3(?: ?code)?(?: que|:|,)? (.+)$/, (m) => cmd('t3_send', { title: m[1], message: m[2] })],
  [new RegExp(`^(?:pregunta|pide|di|encarga)(?:le)? a (${longestFirst(AGENT_ALIASES)})(?: que| si|:|,)? (.+)$`),
    (m) => cmd('delegate_to_agent', { agent: AGENT_ALIASES[fold(m[1])], task: m[2] })],
  [new RegExp(`^(?:cual es el )?estado de (${longestFirst(AGENT_ALIASES)})$`), (m) => cmd('agent_info', { agent: AGENT_ALIASES[fold(m[1])], what: 'estado' })],
]

/** What follows is typed as it is. */
const TYPED = /^[\s¿¡]*(?:(?:por favor|oye|vale|puedes|quiero que)[, ]+)?teclea\s+/i

export function parseCommand(input: string, customApps: string[] = [], routines: string[] = [], programs: string[] = []): Command | null {
  const clean = (ends: RegExp) => input
    .normalize('NFC')
    .replace(ends, '')
    .replace(/^(?:por favor|oye|vale|puedes|quiero que)[, ]+/i, '')
    .replace(/[, ]+por favor$/i, '')
  const text = clean(/^[\s¿¡]+|[\s.,;!?…]+$/g)
  const folded = fold(text)
  // The name of a routine is an order by itself: «buenos días».
  const routine = routines.find((name) => fold(name) === folded)
  if (routine) return cmd('run_routine', { name: routine })
  // Also how it ends.
  const typed = TYPED.test(input) && input.normalize('NFC').replace(TYPED, '').replace(/[, ]+por favor[\s.!]*$/i, '').trim()
  if (typed) return cmd('pc_act', { action: 'escribir', target: typed })
  /** The program that is named after the verb. «Los Sims» has an article of its own, and «osu!» a mark. */
  const named = (verb: string, names: string[]) => [clean(/^[\s¿¡]+|\s+$/g), text]
    .flatMap((said) => (fold(said).startsWith(`${verb} `) ? [fold(said).slice(verb.length + 1)] : []))
    .flatMap((said) => [said, said.replace(/^(?:el |la |los |las )?(?:(?:programa|aplicacion) )?/, '')])
    .map((said) => names.find((name) => fold(name) === said)).find(Boolean)
  const custom = named('abre', customApps)
  if (custom) return cmd('open_app', { name: custom })
  for (const [pattern, build] of rules) {
    const m = new RegExp(pattern.source, 'd').exec(folded)
    if (!m) continue
    const groups = m.indices!.map((range) => (range ? text.slice(range[0], range[1]).trim() : ''))
    const command = build(groups)
    if (command) return command
  }
  // Last, so that a program cannot take the place of an order.
  const [opens, closes] = [named('abre', programs), named('cierra', programs)]
  return opens ? cmd('open_app', { name: opens }) : closes ? cmd('window', { action: 'close', title: closes }) : null
}

const SPOKEN = [
  'activa camara', 'activa la camara', 'desactiva camara', 'desactiva la camara', 'estado de la camara',
  'activa el reconocimiento de manos', 'desactiva el reconocimiento de manos',
  'abre la calculadora', 'abre ajustes', 'abre el explorador de archivos', 'abre el navegador', 'abre el correo', 'abre el bloc de notas',
  'que tiempo hace dentro de mi ordenador', 'como esta mi ordenador',
  'minimiza la ventana', 'maximiza la ventana', 'cambia de ventana', 'cierra el panel', ...Object.keys(MODES).map((m) => `modo ${m}`),
  ...Object.values(PANELS).map((label) => `abre el panel de ${fold(label)}`),
]

/**
 * Whisper sometimes splits or bends a word: "mi ni misa la ventana". When what was heard sounds almost like one
 * fixed order and clearly unlike any order with another meaning, returns that order; otherwise the text as is.
 */
export function repair(heard: string): string {
  // Whisper ends each phrase with a full stop that nobody has said, and this would be typed.
  if (TYPED.test(heard)) return heard.replace(/(?<!\.)\.$/, '')
  // «no minimices la ventana» sounds almost like its opposite.
  if (parseCommand(heard) || /\b(?:no|nunca|jamas)\b/.test(fold(heard))) return heard
  const bare = (t: string) => fold(t).replace(/[^a-z]/g, '').replace(/v/g, 'b')
  const text = bare(heard)
  const ranked = SPOKEN.map((order) => ({ order, off: distance(text, bare(order)) })).sort((a, b) => a.off - b.off)
  const [best] = ranked
  const meaning = JSON.stringify(parseCommand(best.order))
  const rival = ranked.find((r) => JSON.stringify(parseCommand(r.order)) !== meaning)!
  return best.off <= best.order.length * 0.2 && rival.off - best.off >= 2 ? best.order : heard
}
