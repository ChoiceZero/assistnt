# Documentación técnica

## Qué está probado

Última actualización: 28 de diciembre de 2026. «Automático» significa que la prueba se ejecutó y pasó. Nadie ha usado todavía JARVIS con un micrófono, unos altavoces o una webcam físicos.

| Parte | Implementado | Probado automáticamente | Probado físicamente |
|---|---|---|---|
| Voz: activación, órdenes en dos pasos, respuesta hablada | Sí | Sí, con Whisper y Piper reales y una grabación como micrófono | Pendiente |
| Interrumpir a JARVIS mientras habla | Sí | Solo la detección de eco | Pendiente |
| Manos y gestos | Sí | Sí, con MediaPipe real y fotos de manos reales como webcam (menú, puño, dos manos); pinza, arrastre y desplazamiento, con manos sintéticas | Pendiente |
| Conversación con Ollama y `qwen2.5:3b` | Sí | Sí, en Linux | Pendiente |
| Memoria, tareas, permisos, ajustes, reinicio | Sí | Sí | Pendiente |
| Rutinas y automatizaciones | Sí | Sí: horas, intervalos, inicio, ventanas y pausas, con un reloj simulado; crear y ejecutar una, en la interfaz. La llegada de correo, contra un servidor IMAP real de pruebas | Pendiente |
| Órdenes con «/» y habilidades | Sí | Sí, en Chrome y contra el núcleo real. Que un modelo elija bien cuándo usar una habilidad, no | Pendiente |
| Plugins de los agentes | Sí. Claude Code y OpenCode, según la ayuda de sus programas; Codex, Gemini CLI, Copilot, Hermes y OpenClaw, según su documentación | Con programas simulados | Pendiente: no se ha instalado ninguno de verdad |
| Abrir cualquier programa, e instalarlos, actualizarlos y quitarlos | Sí | Sí. En un Windows real de GitHub: lista del menú Inicio, abrir cuatro programas y comprobar sus ventanas, y buscar, instalar y quitar un programa con winget. En Linux, con la aplicación real: abrir y cerrar por el nombre, e instalar, actualizar y quitar un programa con Flatpak. Con winget no había ninguna versión nueva que instalar, y con Flatpak tampoco. Con Snap no se ha instalado nada: solo se ha leído lo que responde | Pendiente |
| Supervisión (preguntar todo, algunas cosas o nada) | Sí | Sí | Pendiente |
| Abrir JARVIS al iniciar sesión | Sí | Solo en Linux: la aplicación real crea y quita su entrada de inicio. En Windows, pendiente | Pendiente |
| Paneles, barra lateral, ratón, teclado | Sí | Sí, en Chrome con la parte nativa simulada | Pendiente |
| Parte nativa (Rust): archivos, papelera, agentes, teléfono, claves, ventanas | Sí | Sí: el programa de pruebas de Windows, ejecutado con Wine. En un Windows real, pendiente | Pendiente |
| Programas dentro del panel Ventanas | Sí | Reconocer y colocar la ventana de otro programa, con Wine; el panel, en Chrome con la parte nativa simulada. Las dos cosas juntas, el correo predeterminado y varios monitores, no | Pendiente |
| Manejar otras ventanas (ratón, teclado y nombres) | Sí | Con Wine: ratón y teclado sobre controles reales. Wine no da los nombres de los controles ni dice cuáles son contraseñas, así que leer una ventana y negarse a escribir contraseñas no se ha comprobado. En Linux, contra programas reales de GTK 3, GTK 4, Qt 6 y Chrome, en X11 y en KWin con Wayland y el diálogo de permiso de KDE; GNOME y otros escritorios con Wayland, no. En GTK 4, un campo normal con el texto oculto no se distingue de uno corriente y JARVIS escribe en él; los campos de contraseña de verdad (`Gtk.PasswordEntry`) sí los rechaza | Pendiente |
| Apagar, suspender y reiniciar el ordenador | Sí | La cuenta atrás, cancelarla y qué orden se daría. Ninguna se ha ejecutado de verdad | Pendiente |
| Parar, arrancar y reiniciar el servidor | Sí | En la interfaz, con la parte nativa simulada; `jarvis-cli`, en Linux con un Docker simulado | Pendiente |
| Ventana de Tauri unida al contenedor | Sí | Sí, en Linux: la aplicación real contra el contenedor real creó una carpeta en el disco. La versión actual, contra el núcleo sin contenedor, guardó una rutina | Pendiente |
| Idiomas (inglés, euskera, gallego y catalán), tema claro y color | Sí | Sí: que ningún texto falte ni sobre, y cambiarlos en la interfaz. Las traducciones no las ha revisado nadie que hable cada idioma | Pendiente |
| Primera puesta en marcha, ayuda, tutoriales, acerca de y privacidad | Sí | Sí, en Chrome | Pendiente |
| Exportar, importar y borrar los datos; estadísticas | Sí | Sí, con la parte nativa simulada | Pendiente |
| Volver a pedir un permiso bloqueado (WebView2) | Sí | No: solo existe en Windows | Pendiente |
| Aviso de versiones nuevas | Sí | Con un servidor simulado: todavía no hay ninguna publicada | No aplica |
| Aplicación en Linux | Sí | La aplicación real contra el núcleo real, en un contenedor con Debian 13: abrir programas y verlos en el panel Ventanas, en Openbox y Xfce con X11 y en KWin 6 con Wayland; una orden hablada con una grabación como micrófono, y su respuesta en voz alta; la cámara simulada de WebKit y una foto de una mano; guardar una clave en GNOME Keyring. Sin probar: un escritorio, un micrófono y una cámara de verdad, KWallet, y varios monitores | Pendiente |
| Windows y Linux en ARM | Solo el flujo que los genera | No | Pendiente |
| Flujos de publicación y firma | Sí | Solo su sintaxis, los nombres de versión y las órdenes que ejecutan. Nunca han funcionado en GitHub | No aplica |
| `jarvis-cli` | Sí | En Linux: ajustes, preguntas y primera puesta en marcha contra el núcleo real, con un Ollama simulado, e instalar y actualizar con el `.deb` y el `.AppImage` desde un servidor simulado. En Windows, con Wine: ajustes, buscar la versión y lanzar el instalador, pero no el instalador mismo. Sin probar: Docker con winget, arrancar los contenedores y descargar el modelo | Pendiente |
| Contenedor del núcleo | Sí | Sí, con Podman: arranca en solo lectura, habla y busca | Pendiente |
| Arranque de los contenedores desde la aplicación | Sí | Solo que Docker Compose acepta el archivo. Nadie lo ha ejecutado con Docker Desktop | Pendiente |
| Instalador de Windows | Sí | Se genera (11,7 MB); nadie lo ha instalado todavía | Pendiente |
| Búsqueda en Internet | Sí | Sí, con SearXNG y búsquedas reales | No aplica |
| Correo | Sí | Sí, contra un servidor IMAP real de pruebas (GreenMail) | Pendiente: ninguna cuenta real |
| Crear imágenes | Sí, según la documentación | Con un servidor simulado | Pendiente: ninguna cuenta real |
| Teléfono Android | Sí, según la documentación | Con un `adb` simulado | Pendiente: ningún teléfono real |
| ElevenLabs (opcional) | Sí, según la documentación | Con un servidor simulado, incluida la vuelta a Piper | Pendiente: ninguna cuenta real |
| Cambiar, descargar y borrar modelos locales | Sí | Sí, en Linux: con Ollama, Whisper y Piper reales, sin contenedor. LM Studio, llama.cpp y vLLM, contra un servidor simulado | Pendiente |
| Motores externos y otros motores locales | Sí | Los tres protocolos contra servidores simulados | Pendiente: ninguno con una cuenta real |
| Claude Code y OpenCode | Sí | Ejecuciones reales en Linux con la versión anterior, de Electron. Con esta, programas simulados | Pendiente |
| Codex, Gemini CLI, Copilot, Aider, Grok, Hermes y OpenClaw (Moltbot) | Sí, según su documentación | Con programas simulados | Pendiente |
| Headroom | Sí | Compresión real comprobada a mano (28 135 a 111 tokens en un registro de prueba, conservando el error); caída del servicio, automática | No aplica |

No está implementado: instalar las versiones nuevas (solo avisa), respuestas palabra a palabra y reconocimiento de objetos o personas. La firma del instalador está preparada, pero necesita que SignPath acepte el proyecto.

## Arquitectura

Dos piezas, unidas por un WebSocket que solo escucha en este ordenador:

```
Windows                                      Docker (proyecto «jarvis»)
+--------------------------------+           +------------------------------+
| JARVIS.exe                     |           | core      IA, voz, memoria   |
|  src/        interfaz          |<--------->|           y funciones        |
|  src-tauri/  archivos, ventanas| 127.0.0.1 | ollama    modelos            |
|              agentes, teléfono,|   :48765  | searxng   búsqueda           |
|              claves            |           +------------------------------+
+--------------------------------+
```

```
src/            Interfaz (React, Three.js), en WebView2 o, en Linux, WebKitGTK
  voice/        Micrófono, detección de voz, reproducción
  vision/       Webcam y MediaPipe, en un worker o, donde no hay WebGL en ellos (WebKitGTK), en la página
  gestures/     De puntos de la mano a gestos, y de gestos a acciones
  holograms/    Núcleo 3D
  components/   Paneles
src-tauri/src/  Lo que toca el ordenador (Rust)
  main.rs       Órdenes que acepta de la interfaz, configuración propia
  desktop.rs    Archivos, carpetas y programas
  window.rs     Ventanas, y colocarlas sobre el panel que les guarda el sitio
  window_linux.rs  Lo mismo en Linux: X11, o guiones de KWin en KDE Plasma con Wayland
  screen.rs     Leer una ventana (UI Automation) y usar el ratón y el teclado
  screen_linux.rs  Lo mismo en Linux: AT-SPI, y el portal RemoteDesktop para el teclado en Wayland
  power.rs      Apagar, suspender y demás
  agents.rs     Agentes de terminal
  apps.rs       Programas instalados, y winget, Flatpak y Snap
  phone.rs      Android con adb
  secrets.rs    Claves
  infra.rs      Arranque y parada de los contenedores
src-tauri/cli/  jarvis-cli, para el terminal
core/           Lo que no necesita el ordenador (Node), dentro del contenedor
  server.ts     Conexión con la interfaz
  ai/           Motores, personalidad, bucle de herramientas, Headroom
  threads.ts    Conversaciones: en memoria, y en disco solo las que se conservan
  routines.ts   Rutinas: cuándo empiezan y ejecución paso a paso
  tools/        Catálogo de funciones, su validación, búsqueda, correo e imágenes
  voice/        Whisper y Piper como procesos aparte
  memory/       SQLite
infra/          Dockerfile y compose.yml
shared/         Tipos, órdenes fijas, proveedores y ajustes, usados por la interfaz y el núcleo
```

Una orden hablada recorre este camino: detección de voz en la interfaz, Whisper en el contenedor, palabra de activación, órdenes fijas y, si ninguna encaja, la IA con herramientas. Toda función pasa por `Toolbox.check`, venga de una frase o de un modelo. Si hay que tocar el ordenador, el núcleo se lo pide a la aplicación, que solo acepta la lista de `Host::act`.

Para añadir una función basta una entrada en `core/tools/catalog.ts`. Para añadir un ajuste, su valor de fábrica en `shared/settings.ts` y una fila en `shared/fields.ts`, de donde salen los dos paneles de ajustes; una prueba falla si falta. Para añadir un motor, una en `shared/providers.ts`. Para añadir un agente, una en `src-tauri/src/agents.rs` y su nombre en `shared/host.ts`.

Las órdenes con «/» están en `shared/slash.ts` y acaban en las mismas funciones que usa la IA, con sus permisos. Las habilidades se guardan en la base de datos (`core/skills.ts`): el modelo recibe la lista de nombres y descripciones, y lee las instrucciones completas con `use_skill`, que no se recortan como los demás resultados. Los plugins de cada agente se manejan con sus propios programas; qué admite cada uno está en la tabla `extend` de `agents.rs`. Los de los programas del ordenador, winget, Flatpak y Snap, en la de `apps.rs`.

T3 Code se maneja con su propio programa, `t3 thread` y `t3 project`, en la carpeta de los agentes. `agents.rs` reduce su JSON a lo que usa el panel, y el texto de los mensajes va por la entrada estándar.

Dentro del contenedor, `localhost` se traduce a tu ordenador (`core/net.ts`), así que las direcciones se escriben como siempre.

### Protocolos de IA

Hay 17 motores y cuatro formas de hablar con ellos: el protocolo de Ollama, el compatible con OpenAI, el SDK oficial de Anthropic y, para Claude Code y Codex, el propio programa. A los cuatro agentes (Claude Code, Codex, Hermes y OpenClaw) no se les ofrecen las herramientas de JARVIS: usan las suyas, con sus propios permisos.

En Claude, si un filtro de seguridad rechaza una petición, el servicio la pasa a otro modelo de Claude (`fallbacks: "default"`).

## Seguridad

- La interfaz solo puede llamar a las órdenes de `src-tauri/capabilities/main.json`, y su CSP no permite conexiones externas.
- El núcleo solo escucha en 127.0.0.1 y no hace nada hasta recibir una clave aleatoria que la aplicación crea en cada ordenador. Una página web abierta en el navegador no puede usarlo.
- El contenedor del núcleo funciona sin privilegios, en solo lectura y sin acceso a tus archivos.
- Las claves se guardan en el Administrador de credenciales de Windows, o con el Secret Service en Linux, y llegan al núcleo sin pasar por la interfaz. Allí están solo en memoria.
- Los programas autorizados salen de una lista cerrada; los tuyos solo se añaden desde el diálogo del sistema. Los demás tienen que estar instalados, se abren sin argumentos y JARVIS pregunta antes. Para instalar solo se acepta un identificador, nunca una dirección ni un archivo. Nunca se ejecuta texto de un modelo en una consola.
- Los archivos se limitan a tus carpetas personales, sin ocultas ni enlaces que salgan de ellas. No se abren ejecutables ni scripts como documentos.
- Borrar envía a la papelera. Las acciones delicadas piden permiso, salvo que elijas «Aceptar todo» o las marques como «Nunca» en el panel Supervisión. Si no contestas a tiempo (55 segundos de fábrica), la respuesta es no.
- `jarvis-cli` habla con el núcleo por HTTP (`POST /call`) con la misma clave que la ventana, y no la desconecta. Los ajustes de supervisión exigen un terminal y una confirmación. Para cerrar la aplicación abierta ejecuta `jarvis --quit`, que se lo pide a esa.
- Parar el servidor a propósito deja `server-stopped` en la carpeta de datos, para que una ventana abierta no lo arranque sola al perder la conexión. Arrancarlo lo borra.
- Antes de pulsar en una ventana se comprueba que ese punto es suyo. No se usa la tecla Windows ni se manejan terminales: ahí escribir es ejecutar.
- Ninguna función ni orden de voz puede cambiar el nivel de supervisión, las direcciones a las que van los datos ni el permiso de la cámara. Una rutina no puede crear ni ejecutar otras, guardar habilidades ni instalar plugins o programas.
- La cámara arranca apagada y un aviso la señala mientras está encendida. El modo privacidad apaga cámara y micrófono.
- El audio se transcribe en el equipo y no se guarda. Los registros del núcleo se ven con `docker logs jarvis-core-1`.
- Cada clave se ata al servidor para el que se escribió.
- El correo se abre en solo lectura. Páginas, correos, ventanas y pantallas del teléfono se entregan a la IA como datos; aun así, un texto malicioso podría influir en lo que responde, y por eso las acciones delicadas piden permiso de fábrica. Con «Aceptar todo» esa protección desaparece.

Límite conocido: un agente con permiso para modificar archivos actúa con tu usuario, así que puede leer la clave del núcleo y simular un terminal. JARVIS le da una carpeta de trabajo, pero quien impone los límites es el propio agente.

## Cambios respecto a la especificación

- **Tauri en vez de Electron**, y todo lo que no necesita Windows en contenedores. A cambio, ahora hace falta Docker Desktop, y la primera puesta en marcha descarga varios gigas.
- **Permisos de micrófono y cámara**: los pide WebView2 la primera vez, con su propio diálogo.
- **Botón para arrancar Ollama**: ya no existe, porque arranca con los demás contenedores.
- **Paneles en HTML con transformaciones 3D**, sobre el núcleo en Three.js, en vez de texturas dentro de la escena: el texto queda nítido y funcionan el teclado, los formularios y los lectores de pantalla.
- **Three.js sin React Three Fiber**: hay una sola escena.
- **SQLite integrado en Node** en vez de un módulo nativo: nada que compilar al instalar.
- **Detección de voz por energía** con ruido de fondo adaptable. En habitaciones muy ruidosas, un modelo como Silero sería mejor.
- **Whisper `base` cuantizado**: tarda unos 0,8 s por frase, frente a unos 3 s de `small`, y reconoció igual de bien la palabra de activación en las pruebas. En una tanda de 40 frases de Piper acertó 39. Las órdenes fijas casi bien oídas se corrigen (`repair` en `shared/commands.ts`).
- **La voz no lleva la palabra de activación en un detector aparte**: se transcribe cada frase en local y se busca «Jarvis» al principio.

## Rendimiento medido

En un portátil Linux con gráfica Intel UHD 630, sin pantalla: manos analizadas entre 8 y 22 veces por segundo, con 40 a 110 ms de latencia. En una sola medición, MediaPipe fue más rápido en CPU (73 ms) que en esa gráfica (109 ms); JARVIS usa la gráfica si hay una real. En Windows no se ha medido.

## Pruebas

- `npm test`: lógica, protocolos, permisos y el núcleo completo con una aplicación simulada. Incluye una conversación de Piper con Whisper si se ejecutó `node infra/engines.mjs`.
- `cargo test`: archivos, agentes, teléfono; en Windows, además, una ventana real y el almacén de claves.
- `npm run e2e`: seis partes en paralelo, con la interfaz en Chrome, el núcleo real y la parte nativa simulada: `desk`, `panels`, `pages`, `voice`, `hands` y `brain`. Esta última se omite, y lo dice, si no hay Ollama. `node tests/e2e/run.mjs voice` ejecuta una sola.
- `JARVIS_EXE=ruta` hace lo mismo con la aplicación instalada en Windows, sin simular nada salvo el contenedor: el núcleo se ejecuta directamente.
- `JARVIS_CORE_TOKEN` hace que la aplicación se conecte a un núcleo ya arrancado y no toque Docker; `JARVIS_DATA` cambia la carpeta de datos.

## Publicar una versión

En GitHub, **Actions > Release** (versión normal) o **Prerelease** (de prueba) y **Run workflow**. Los dos ejecutan antes las pruebas, crean los instaladores y el contenedor, y publican la versión con la lista de cambios. El nombre sale de las etiquetas de git (`.github/scripts/release.py`), así que no hay que cambiar ningún archivo. El botón solo aparece cuando los flujos están en la rama `main`.

El contenedor queda en `ghcr.io/choicezero/jarvis-core`. La aplicación crea el suyo en cada ordenador; para que use el publicado, antes de abrirla:

```
docker pull ghcr.io/choicezero/jarvis-core:2026.12.1
docker tag ghcr.io/choicezero/jarvis-core:2026.12.1 jarvis-core:2026.12.1
```

### Firmar los instaladores

SignPath Foundation firma gratis software libre que ya tenga una versión publicada. Solo puede hacerlo quien mantiene el proyecto:

1. Con el repositorio público y una versión publicada, pide la firma en [signpath.org](https://signpath.org) y activa la verificación en dos pasos en GitHub.
2. En SignPath, crea el proyecto, enlaza «GitHub.com» como sistema de confianza, pega `.signpath/artifact-configuration.xml` como configuración y comprueba que la política de firma se llama `release-signing`.
3. En GitHub, crea las variables y el secreto. Las tres órdenes preguntan el valor; no lo escribas en ningún archivo:

```
gh variable set SIGNPATH_PROJECT_SLUG
gh variable set SIGNPATH_ORGANIZATION_ID
gh secret set SIGNPATH_API_TOKEN
```

Desde entonces, cada versión normal espera a que apruebes en SignPath cuatro peticiones: el programa y el instalador, para x64 y para ARM64. Hay dos horas y media para cada una. Si falta una firma o no es válida, no se publica nada. Después, cambia en el README el aviso de SmartScreen y la sección de firma.

## Problemas frecuentes

| Síntoma | Qué hacer |
|---|---|
| «Docker no está en marcha» | Abre Docker Desktop, espera a que arranque y pulsa **Reintentar** |
| «No hay conexión con ollama:11434» | Mira en Docker Desktop si el contenedor `ollama` está en marcha |
| La búsqueda dice que los buscadores no responden | Suele ser un bloqueo temporal. Prueba dentro de un rato |
| No responde a «Jarvis» | Mira el nivel del micrófono en Configuración y sube la sensibilidad. Comprueba Windows > Privacidad > Micrófono |
| «Otra aplicación está usando la cámara» | Cierra la videollamada u otra aplicación que la use |
| Un agente termina con error de sesión | Ábrelo una vez en una terminal e inicia sesión |
