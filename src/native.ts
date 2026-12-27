import { fill, language, tr } from '../shared/i18n'

/**
 * What the native side says, which is always in Spanish. `{0}` is anything. A test checks that no message of
 * src-tauri is missing.
 */
export const NATIVE = [
  '{0} ha terminado con error {1}.', '{0} ha terminado sin devolver texto.', 'No conozco el agente «{0}».', '{0} no está instalado. Más información en {1}', 'No puedo usar la carpeta {0}: {1}', '{0} no ofrece «{1}».', 'El canal no es válido.',
  'OpenClaw no admite mensajes de varias líneas en Windows. Escríbelo en una sola.', 'OpenClaw necesita un destinatario.', '{0} no envía mensajes.', 'T3 Code espera tu respuesta en ese hilo. Lo tienes en el panel Hilos.', 'T3 Code no sabe qué modelo usar. Elige uno por defecto en sus ajustes, en el apartado Threads, y vuelve a intentarlo.',
  'No entiendo lo que ha respondido T3 Code. Puede que necesite actualizarse.', 'T3 Code no está abierto. Ábrelo y vuelve a intentarlo.', 'Mensaje enviado a T3 Code.', 'Hilo empezado en T3 Code.', 'Mensaje enviado por {0}.',
  'No existe «{0}».', 'Esa ruta está fuera de tus carpetas personales.', 'Hay demasiado que mirar para estar seguro de cuál es «{0}». Dime la ruta completa.',
  'No encuentro ninguna carpeta con el nombre «{0}».', 'No encuentro ningún archivo con el nombre «{0}».', 'Hay {0} coincidencias con «{1}». Dime cuál.', 'Dime qué nombre buscar.',
  'Eso no es una carpeta.', 'He abierto la carpeta {0}.', 'Eso es una carpeta, no un archivo.', 'Por seguridad no abro programas ni scripts como si fueran archivos.', 'He abierto {0}.',
  '«{0}» no es un nombre de carpeta válido.', 'He creado la carpeta {0} en {1}.', 'Ya existe «{0}» en {1}.', 'No he podido crear la carpeta: {0}', 'No borro carpetas principales del usuario.',
  'El archivo sigue en su sitio: Windows no lo ha movido.', 'He enviado {0} a la papelera.', 'Windows no ha podido abrirlo (error {0}).', 'No se ha podido abrir: {0}', 'No se ha podido enviar a la papelera: {0}',
  'La infraestructura ha respondido: {0}', 'Sin conexión con la infraestructura: {0}', 'Docker no está instalado. Instala Docker Desktop desde docker.com y vuelve a intentarlo.', 'Arrancando Docker...',
  'Docker no está en marcha. Abre Docker Desktop, espera a que arranque y vuelve a intentarlo.', 'No he podido usar Docker: {0}', 'Docker ha fallado: {0}', 'Preparando el contenedor...', 'Arrancando los contenedores...',
  'No encuentro el programa de «{0}» en este ordenador.', '«{0}» no está en la lista de aplicaciones autorizadas. Puedes añadirla en Configuración.', 'La imagen no es válida.', 'El proveedor no ha devuelto una imagen.',
  'No he podido guardar la imagen: {0}', 'Falta «{0}».', 'La función «{0}» no existe.', 'No he podido cambiar el inicio automático: {0}', 'Escribe primero el nombre con el que la llamarás.', 'Dato no válido.',
  'Falta adb. Instala las «platform-tools» de Android en el ordenador.', 'El teléfono ha fallado: {0}', 'No hay ningún teléfono conectado. Conéctalo por USB y activa la depuración USB en las opciones de desarrollador.',
  'El teléfono espera tu permiso. Acepta la depuración USB en su pantalla.', 'El teléfono no responde. Desconéctalo y vuelve a conectarlo.', 'Hay varios teléfonos conectados. Deja solo uno.', 'No encuentro «{0}» en el teléfono.',
  'Hay varias coincidencias con «{0}»: {1}. Dime cuál.', 'He tocado «{0}» en el teléfono.', 'Punto no válido.', 'Hecho.', 'Android solo admite por este medio texto sin acentos, eñes ni emojis.', 'He escrito el texto en el teléfono.',
  'No sé el tamaño de la pantalla del teléfono.', 'He deslizado la pantalla del teléfono.', 'He vuelto atrás en el teléfono.', 'He ido a la pantalla de inicio del teléfono.', 'He abierto {0} en el teléfono.', 'No conozco esa acción del teléfono.',
  'No he podido iniciar {0}: {1}', 'Tarea cancelada.', '{0} ha superado el tiempo máximo.', 'No he podido guardar {0}: {1}', 'No puedo usar el almacén de Windows: {0}', 'No he podido guardar la clave: {0}',
  'Este sistema no permite cifrar la clave, así que no la guardo.', 'No puedo leer los datos del sistema: {0}', 'La gestión de ventanas solo funciona en Windows.', 'No hay ninguna ventana abierta.', 'No encuentro ninguna ventana «{0}».',
  'No hay ventanas abiertas.', 'Hay {0} ventanas abiertas.', 'He minimizado «{0}».', 'He maximizado «{0}».', 'He cambiado a «{0}».', 'He cerrado «{0}».', 'No conozco esa acción de ventana.',
  '«{0}» no se ha cerrado. Puede que esté preguntando si quieres guardar.', 'Windows no ha aplicado el cambio a «{0}».',
]

const fixed = (text: string) => text.replace(/\{\d\}/g, '').length
/** The most specific first: "He abierto la carpeta X" is also "He abierto X". */
const patterns = [...NATIVE].sort((a, b) => fixed(b) - fixed(a))
  .map((key) => [key, new RegExp(`^${key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.+?)')}$`)] as const)

/** Translates the first line; the rest are names and paths. */
export function fromNative(text: string): string {
  if (language() === 'es') return text
  const [first, ...rest] = text.split('\n')
  for (const [key, pattern] of patterns) {
    const found = pattern.exec(first)
    if (found) return [fill(tr(key), found.slice(1)), ...rest].join('\n')
  }
  return text
}
