# Documentación técnica

## Qué está probado

Última actualización: 27 de diciembre de 2026. «Automático» significa que la prueba se ejecutó y pasó. Nadie ha usado todavía JARVIS con un micrófono, unos altavoces o una webcam físicos.

| Parte | Implementado | Probado automáticamente | Probado físicamente |
|---|---|---|---|
| Voz: activación, órdenes en dos pasos, respuesta hablada | Sí | Sí, con Whisper y Piper reales y una grabación como micrófono | Pendiente |
| Interrumpir a JARVIS mientras habla | Sí | Solo la detección de eco | Pendiente |
| Manos y gestos | Sí | Sí, con MediaPipe real y fotos de manos reales como webcam (menú, puño, dos manos); pinza, arrastre y desplazamiento, con manos sintéticas | Pendiente |
| Conversación con Ollama y `qwen2.5:3b` | Sí | Sí, en Linux | Pendiente |
| Memoria, tareas, permisos, ajustes, reinicio | Sí | Sí | Pendiente |
| Rutinas y automatizaciones | Sí | Sí: horas, intervalos, inicio, ventanas y pausas, con un reloj simulado; crear y ejecutar una, en la interfaz. La llegada de correo, contra un servidor IMAP real de pruebas | Pendiente |
| Supervisión (preguntar todo, algunas cosas o nada) | Sí | Sí | Pendiente |
| Abrir JARVIS al iniciar sesión | Sí | Solo en Linux: la aplicación real crea y quita su entrada de inicio. En Windows, pendiente | Pendiente |
| Paneles, barra lateral, ratón, teclado | Sí | Sí, en Chrome con la parte nativa simulada | Pendiente |
| Parte nativa (Rust): archivos, papelera, agentes, teléfono, claves, ventanas | Sí | Sí: el programa de pruebas de Windows, ejecutado con Wine. En un Windows real, pendiente | Pendiente |
| Ventana de Tauri unida al contenedor | Sí | Sí, en Linux: la aplicación real contra el contenedor real creó una carpeta en el disco. La versión actual, contra el núcleo sin contenedor, guardó una rutina | Pendiente |
| Contenedor del núcleo | Sí | Sí, con Podman: arranca en solo lectura, habla y busca | Pendiente |
| Arranque de los contenedores desde la aplicación | Sí | Solo que Docker Compose acepta el archivo. Nadie lo ha ejecutado con Docker Desktop | Pendiente |
| Instalador de Windows | Sí | Se genera (11,7 MB); nadie lo ha instalado todavía | Pendiente |
| Búsqueda en Internet | Sí | Sí, con SearXNG y búsquedas reales | No aplica |
| Correo | Sí | Sí, contra un servidor IMAP real de pruebas (GreenMail) | Pendiente: ninguna cuenta real |
| Crear imágenes | Sí, según la documentación | Con un servidor simulado | Pendiente: ninguna cuenta real |
| Teléfono Android | Sí, según la documentación | Con un `adb` simulado | Pendiente: ningún teléfono real |
| ElevenLabs (opcional) | Sí, según la documentación | Con un servidor simulado, incluida la vuelta a Piper | Pendiente: ninguna cuenta real |
| Motores externos y otros motores locales | Sí | Los tres protocolos contra servidores simulados | Pendiente: ninguno con una cuenta real |
| Claude Code y OpenCode | Sí | Ejecuciones reales en Linux con la versión anterior, de Electron. Con esta, programas simulados | Pendiente |
| Codex, Gemini CLI, Copilot, Aider, Grok, Hermes y OpenClaw (Moltbot) | Sí, según su documentación | Con programas simulados | Pendiente |
| Headroom | Sí | Compresión real comprobada a mano (28 135 a 111 tokens en un registro de prueba, conservando el error); caída del servicio, automática | No aplica |

No está implementado: actualizaciones automáticas (eran opcionales y el repositorio es privado, así que una aplicación instalada no podría descargarlas), firma del instalador, respuestas palabra a palabra y reconocimiento de objetos o personas.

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
src/            Interfaz (React, Three.js), en WebView2
  voice/        Micrófono, detección de voz, reproducción
  vision/       Webcam y MediaPipe en un worker
  gestures/     De puntos de la mano a gestos, y de gestos a acciones
  holograms/    Núcleo 3D
  components/   Paneles
src-tauri/src/  Lo que toca el ordenador (Rust)
  main.rs       Órdenes que acepta de la interfaz, configuración propia
  desktop.rs    Archivos, carpetas y programas
  window.rs     Ventanas
  agents.rs     Agentes de terminal
  phone.rs      Android con adb
  secrets.rs    Claves
  infra.rs      Arranque de los contenedores
core/           Lo que no necesita el ordenador (Node), dentro del contenedor
  server.ts     Conexión con la interfaz
  ai/           Motores, personalidad, bucle de herramientas, Headroom
  routines.ts   Rutinas: cuándo empiezan y ejecución paso a paso
  tools/        Catálogo de funciones, su validación, búsqueda, correo e imágenes
  voice/        Whisper y Piper como procesos aparte
  memory/       SQLite
infra/          Dockerfile y compose.yml
shared/         Tipos, órdenes fijas, proveedores y ajustes, usados por la interfaz y el núcleo
```

Una orden hablada recorre este camino: detección de voz en la interfaz, Whisper en el contenedor, palabra de activación, órdenes fijas y, si ninguna encaja, la IA con herramientas. Toda función pasa por `Toolbox.check`, venga de una frase o de un modelo. Si hay que tocar el ordenador, el núcleo se lo pide a la aplicación, que solo acepta la lista de `Host::act`.

Para añadir una función basta una entrada en `core/tools/catalog.ts`. Para añadir un ajuste, su valor de fábrica en `shared/settings.ts` y una fila en `shared/fields.ts`, de donde salen los dos paneles de ajustes; una prueba falla si falta. Para añadir un motor, una en `shared/providers.ts`. Para añadir un agente, una en `src-tauri/src/agents.rs` y su nombre en `shared/host.ts`.

Dentro del contenedor, `localhost` se traduce a tu ordenador (`core/net.ts`), así que las direcciones se escriben como siempre.

### Protocolos de IA

Hay 17 motores y cuatro formas de hablar con ellos: el protocolo de Ollama, el compatible con OpenAI, el SDK oficial de Anthropic y, para Claude Code y Codex, el propio programa. A los cuatro agentes (Claude Code, Codex, Hermes y OpenClaw) no se les ofrecen las herramientas de JARVIS: usan las suyas, con sus propios permisos.

En Claude, si un filtro de seguridad rechaza una petición, el servicio la pasa a otro modelo de Claude (`fallbacks: "default"`).

## Seguridad

- La interfaz solo puede llamar a las órdenes de `src-tauri/capabilities/main.json`, y su CSP no permite conexiones externas.
- El núcleo solo escucha en 127.0.0.1 y no hace nada hasta recibir una clave aleatoria que la aplicación crea en cada ordenador. Una página web abierta en el navegador no puede usarlo.
- El contenedor del núcleo funciona sin privilegios, en solo lectura y sin acceso a tus archivos.
- Las claves se guardan en el Administrador de credenciales de Windows y llegan al núcleo sin pasar por la interfaz. Allí están solo en memoria.
- Los programas salen de una lista cerrada; los tuyos solo se añaden desde el diálogo del sistema. Nunca se ejecuta texto de un modelo en una consola.
- Los archivos se limitan a tus carpetas personales, sin ocultas ni enlaces que salgan de ellas. No se abren ejecutables ni scripts como documentos.
- Borrar envía a la papelera. Las acciones delicadas piden permiso, salvo que elijas «Aceptar todo» o las marques como «Nunca» en el panel Supervisión. Si no contestas a tiempo (55 segundos de fábrica), la respuesta es no.
- Ninguna función ni orden de voz puede cambiar el nivel de supervisión, y una rutina no puede crear ni ejecutar otras.
- La cámara arranca apagada y un aviso la señala mientras está encendida. El modo privacidad apaga cámara y micrófono.
- El audio se transcribe en el equipo y no se guarda. Los registros del núcleo se ven con `docker logs jarvis-core-1`.
- Cada clave se ata al servidor para el que se escribió.
- El correo se abre en solo lectura. Páginas, correos y pantallas del teléfono se entregan a la IA como datos; aun así, un texto malicioso podría influir en lo que responde, y por eso las acciones delicadas piden permiso de fábrica. Con «Aceptar todo» esa protección desaparece.

Límite conocido: un agente con permiso para modificar archivos actúa con tu usuario. JARVIS le da una carpeta de trabajo, pero quien impone los límites es el propio agente.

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

## Problemas frecuentes

| Síntoma | Qué hacer |
|---|---|
| «Docker no está en marcha» | Abre Docker Desktop, espera a que arranque y pulsa **Reintentar** |
| «No hay conexión con ollama:11434» | Mira en Docker Desktop si el contenedor `ollama` está en marcha |
| La búsqueda dice que los buscadores no responden | Suele ser un bloqueo temporal. Prueba dentro de un rato |
| No responde a «Jarvis» | Mira el nivel del micrófono en Configuración y sube la sensibilidad. Comprueba Windows > Privacidad > Micrófono |
| «Otra aplicación está usando la cámara» | Cierra la videollamada u otra aplicación que la use |
| Un agente termina con error de sesión | Ábrelo una vez en una terminal e inicia sesión |
