import { fill, language, tr } from '../shared/i18n'

/**
 * What the native side says, which is always in Spanish. `{0}` is anything. A test checks that no message of
 * src-tauri is missing.
 */
export const NATIVE = [
  '{0} ha terminado con error {1}.', '{0} ha terminado sin devolver texto.', 'No conozco el agente «{0}».', '{0} no está instalado. Más información en {1}', 'No puedo usar la carpeta {0}: {1}', '{0} no ofrece «{1}».', 'Ese nombre no vale. Usa el del plugin, «plugin@origen», «usuario/repositorio» o su dirección.', 'El canal no es válido.',
  'OpenClaw no admite mensajes de varias líneas en Windows. Escríbelo en una sola.', 'OpenClaw necesita un destinatario.', '{0} no envía mensajes.', 'T3 Code espera tu respuesta en ese hilo. Lo tienes en el panel Hilos.', 'T3 Code no sabe qué modelo usar. Elige uno por defecto en sus ajustes, en el apartado Threads, y vuelve a intentarlo.',
  'No entiendo lo que ha respondido T3 Code. Puede que necesite actualizarse.', 'T3 Code no está abierto. Ábrelo y vuelve a intentarlo.', 'Mensaje enviado a T3 Code.', 'Hilo empezado en T3 Code.', 'Mensaje enviado por {0}.',
  'No existe «{0}».', 'Esa ruta está fuera de tus carpetas personales.', 'Hay demasiado que mirar para estar seguro de cuál es «{0}». Dime la ruta completa.',
  'No encuentro ninguna carpeta con el nombre «{0}».', 'No encuentro ningún archivo con el nombre «{0}».', 'Hay {0} coincidencias con «{1}». Dime cuál.', 'Dime qué nombre buscar.',
  'Eso no es una carpeta.', 'He abierto la carpeta {0}.', 'Eso es una carpeta, no un archivo.', 'Por seguridad no abro programas ni scripts como si fueran archivos.', 'He abierto {0}.',
  '«{0}» no es un nombre de carpeta válido.', 'He creado la carpeta {0} en {1}.', 'Ya existe «{0}» en {1}.', 'No he podido crear la carpeta: {0}', 'No borro carpetas principales del usuario.',
  'El archivo sigue en su sitio: el sistema no lo ha movido.', 'He enviado {0} a la papelera.', 'Windows no ha podido abrirlo (error {0}).', 'No se ha podido abrir: {0}', 'No se ha podido enviar a la papelera: {0}',
  'La infraestructura ha respondido: {0}', 'Sin conexión con la infraestructura: {0}', 'Docker no está instalado. Instala Docker Desktop desde docker.com y vuelve a intentarlo.', 'Arrancando Docker...',
  'Docker no está en marcha. Abre Docker Desktop, espera a que arranque y vuelve a intentarlo.', 'No he podido usar Docker: {0}', 'Docker ha fallado: {0}', 'Preparando el contenedor...', 'Arrancando los contenedores...',
  'No encuentro el programa de «{0}» en este ordenador.', 'No encuentro ningún programa que se llame «{0}» en este ordenador. Puedes añadirlo en Configuración.', 'No encuentro winget, Flatpak ni Snap en este ordenador.', '{0} no está en este ordenador.', 'Dime de dónde: {0}.', 'No hay nada que actualizar.', 'Ese nombre no vale. Busca antes el programa y usa su identificador.', 'La imagen no es válida.',
  'No hay ningún programa de correo predeterminado. Prueba «abre gmail» o «abre outlook», o añade el tuyo en Configuración.', 'El proveedor no ha devuelto una imagen.',
  'No he podido guardar la imagen: {0}', 'Falta «{0}».', 'La función «{0}» no existe.', 'No he podido cambiar el inicio automático: {0}', 'Escribe primero el nombre con el que la llamarás.', 'Dato no válido.',
  'Falta adb. Instala las «platform-tools» de Android en el ordenador.', 'El teléfono ha fallado: {0}', 'No hay ningún teléfono conectado. Conéctalo por USB y activa la depuración USB en las opciones de desarrollador.',
  'El teléfono espera tu permiso. Acepta la depuración USB en su pantalla.', 'El teléfono no responde. Desconéctalo y vuelve a conectarlo.', 'Hay varios teléfonos conectados. Deja solo uno.', 'No encuentro «{0}» en el teléfono.',
  'Hay varias coincidencias con «{0}»: {1}. Dime cuál.', 'He tocado «{0}» en el teléfono.', 'Punto no válido.', 'Hecho.', 'Android solo admite por este medio texto sin acentos, eñes ni emojis.', 'He escrito el texto en el teléfono.',
  'No sé el tamaño de la pantalla del teléfono.', 'He deslizado la pantalla del teléfono.', 'He vuelto atrás en el teléfono.', 'He ido a la pantalla de inicio del teléfono.', 'He abierto {0} en el teléfono.', 'No conozco esa acción del teléfono.',
  'No he podido iniciar {0}: {1}', 'Tarea cancelada.', '{0} ha superado el tiempo máximo.', 'No he podido guardar {0}: {1}', 'No puedo usar el almacén de claves del sistema: {0}', 'No he podido guardar la clave: {0}',
  'No puedo leer los datos del sistema: {0}', 'Este escritorio no deja que otros programas manejen sus ventanas. Con X11 y con KDE Plasma sí puedo.', 'No hay ninguna ventana abierta.', 'No encuentro ninguna ventana «{0}».',
  'No hay ventanas abiertas.', 'Hay {0} ventanas abiertas.', 'He minimizado «{0}».', 'He maximizado «{0}».', 'He cambiado a «{0}».', 'He cerrado «{0}».', 'No conozco esa acción de ventana.',
  '«{0}» no se ha cerrado. Puede que esté preguntando si quieres guardar.', 'Windows no ha aplicado el cambio a «{0}».', 'El escritorio no ha aplicado el cambio a «{0}».', 'No encuentro ninguna ventana con ese nombre.', 'El escritorio no me ha obedecido: {0}', 'No encuentro ningún programa de «{0}» en este ordenador. Puedes añadir el tuyo en Configuración.',
  'No conozco esa acción del ordenador.', 'Suspenderé el ordenador en 15 segundos. Di «para» si cambias de idea.', 'Hibernaré el ordenador en 15 segundos. Di «para» si cambias de idea.', 'Cerraré tu sesión en 15 segundos. Di «para» si cambias de idea.',
  'Reiniciaré el ordenador en 15 segundos. Di «para» si cambias de idea.', 'Apagaré el ordenador en 15 segundos. Di «para» si cambias de idea.', 'Cancelado. El ordenador sigue como estaba.', 'No había nada que cancelar.',
  'He bloqueado el ordenador.', 'Este ordenador no permite suspenderse.', 'La hibernación está desactivada en este ordenador.', 'Este ordenador no sabe hacer eso.',
  'Falta el programa {0} en este ordenador.', 'El ordenador no ha obedecido: {0}', 'El servidor en marcha no es de los contenedores de JARVIS, así que no puedo pararlo.', 'Por seguridad no uso la tecla Windows.',
  'No conozco la tecla «{0}».', 'Windows no me deja leer la pantalla: {0}', 'Windows no me ha dejado usar el ratón ni el teclado.',
  'Otra ventana tapa «{0}».', 'Por seguridad no manejo ventanas de comandos.', '«{0}» se ejecuta como administrador y Windows no me deja manejarla.', 'No encuentro «{0}» en «{1}».',
  'He pulsado «{0}» en «{1}».', 'No escribo en los campos de contraseña. Hazlo tú.', 'He escrito el texto en «{0}».', 'He pulsado {0} en «{1}».',
  'He desplazado «{0}».',
  'Linux no me deja leer la pantalla: {0}', 'Linux no me ha dejado usar el ratón ni el teclado: {0}', 'Hay varias ventanas abiertas. Dime en cuál: {0}',
  'Un programa no me responde. Puede que espere a que contestes una pregunta en su ventana.', 'No puedo poner delante «{0}». Hazlo tú y repite la orden.',
  'No encuentro ninguna ventana «{0}». Si está abierta, ciérrala y vuelve a abrirla: algunos navegadores solo se dejan manejar así.',
  'No me has dado permiso para usar el teclado.', 'El escritorio no me deja usar el teclado: {0}', 'El programa no deja pulsar «{0}» desde fuera.',
  'No sé en qué campo escribir. Pulsa uno antes.', 'Lo he escrito, pero faltan las letras que no están en tu teclado. Revísalo.', 'He dejado de escribir porque la ventana ya no está delante. Revisa lo que falta.',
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
