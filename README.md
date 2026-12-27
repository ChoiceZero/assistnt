<img src="assets/icon.svg" width="64" height="64" alt="">

# J.A.R.V.I.S.

Asistente personal para Windows 10 y 11 con voz, memoria, control del escritorio y del teléfono, gestos con la mano e interfaz holográfica. La voz, la visión, la memoria y la IA funcionan en tu ordenador; solo sale algo a Internet si eliges un servicio externo, haces una búsqueda, lees el correo o le encargas algo a un agente que lo use. El panel **Seguridad** muestra en cada momento qué puede salir.

La aplicación es una ventana de Tauri. Todo lo que no necesita Windows (la IA, la voz, la memoria y el buscador) va aparte, en contenedores de Docker que ella misma arranca.

## Instalarlo

1. Instala [Docker Desktop](https://www.docker.com/products/docker-desktop/) y ábrelo una vez para aceptar sus condiciones. Es gratis para uso personal; las empresas grandes necesitan una licencia de pago.
2. Descarga de [Releases](https://github.com/ChoiceZero/assistnt/releases) el archivo para tu ordenador y ejecútalo:

   | Sistema | Archivo |
   |---|---|
   | Windows, procesador Intel o AMD | `JARVIS-<versión>-windows-x64.exe` |
   | Windows, procesador ARM | `JARVIS-<versión>-windows-arm64.exe` |
   | Linux, Intel o AMD | `JARVIS-<versión>-linux-x64.deb` o `.AppImage` |
   | Linux, ARM | `JARVIS-<versión>-linux-arm64.deb` o `.AppImage` |

   El instalador de Windows no está firmado, así que SmartScreen avisará: «Más información» y «Ejecutar de todas formas». Mientras no haya ninguna versión publicada, puedes [crear el instalador tú](#desarrollo).
3. Abre JARVIS. Un asistente te pregunta tu nombre, el idioma, el micrófono y el modelo de IA; puedes saltártelo. La primera vez prepara los contenedores: descarga varios gigas y puede tardar varios minutos. Windows te preguntará si puede usar el micrófono y, cuando la enciendas, la cámara.
4. Si no descargaste el modelo entonces, ve a **Todos > Inteligencia artificial** y pulsa **Descargar** (`qwen2.5:3b`, 1,9 GB).

Ollama dentro de Docker usa el procesador. Si tienes una tarjeta gráfica y prefieres aprovecharla, instala [Ollama para Windows](https://ollama.com/download) y escribe `http://localhost:11434` como dirección en ese mismo panel.

Al cerrar la ventana los contenedores siguen en marcha. Para pararlos usa Docker Desktop: el grupo se llama `jarvis`. Ahí están también tus recuerdos, en el volumen `jarvis_data`; desinstalar JARVIS no los borra.

### Desde un terminal

`jarvis-cli` hace lo mismo sin ventanas. Viene con la aplicación, y también suelto en [Releases](https://github.com/ChoiceZero/assistnt/releases) para instalarla con él:

| Orden | Qué hace |
|---|---|
| `jarvis-cli install` | Comprueba si tienes Docker, descarga JARVIS y lo instala |
| `jarvis-cli setup` | Pregunta el idioma, tu nombre, el micrófono y el modelo de IA. Arranca los contenedores si hace falta |
| `jarvis-cli update` | Instala la última versión, si es más nueva. Cierra JARVIS si está abierto |
| `jarvis-cli options` | Enseña todos los ajustes. `options voz` busca, y `options voice.rate` enseña uno y lo que admite |
| `jarvis-cli options set voice.rate 1.2` | Cambia un ajuste. `options reset voice.rate` lo devuelve a su valor de fábrica |
| `jarvis-cli status` | Dice si JARVIS y su servidor están en marcha |
| `jarvis-cli start` | Arranca el servidor y abre JARVIS. Con `stop` se cierra todo y con `restart` se vuelve a arrancar. Añade `server` o `app` para solo uno de los dos |
| `jarvis-cli power sleep` | Suspende el ordenador. También `lock`, `hibernate`, `signout`, `restart` y `shutdown`; estos tres últimos preguntan antes, salvo con `--yes` |

`install` y `update` admiten `--pre`, para las versiones de prueba, y `--yes`, para no preguntar. Las claves, el micrófono y la cámara concretos se eligen en la ventana.

En Windows está en `%LOCALAPPDATA%\JARVIS\jarvis-cli.exe`, que no se añade al PATH; en PowerShell, `& "$env:LOCALAPPDATA\JARVIS\jarvis-cli.exe" options`. En Linux, con el `.deb`, basta con `jarvis-cli`. El archivo suelto de Linux necesita antes `chmod +x`. Con el AppImage no viene incluido: usa el suelto.

### En Linux y en ARM

JARVIS está pensado para Windows. En Linux basta con Docker Engine y su complemento Compose, y tu usuario tiene que poder usar `docker`. Allí no maneja ventanas, no abre los programas de Windows de su lista y no guarda claves, así que no sirven el correo, las imágenes ni los motores de IA con clave. Ollama, los agentes ya instalados, la memoria, las rutinas y los archivos sí funcionan. El micrófono y la cámara no se han probado.

En los procesadores ARM, Docker tiene que emular el contenedor del núcleo, porque Whisper y Piper no se publican para ellos. Nadie lo ha probado todavía.

## Usarlo

Di «Jarvis» y la orden, o escríbela abajo.

| Para | Ejemplos |
|---|---|
| Programas y carpetas, que se ven en grande dentro de JARVIS | «abre el navegador», «abre el correo», «abre descargas», «crea una carpeta llamada Viajes en documentos» |
| Archivos | «busca el archivo factura», «abre el archivo factura» |
| Ventanas | «qué ventanas hay abiertas», «minimiza la ventana», «cambia a paint», «cierra la ventana» |
| Dentro de una ventana | «mira la pantalla», «pulsa Guardar», «pulsa Archivo > Guardar», «escribe hola en la ventana», «pulsa Ctrl+S» |
| Ordenador | «apaga el ordenador», «reinicia el ordenador», «suspende el ordenador», «bloquea la pantalla», «cancela el apagado» |
| Servidor de JARVIS | «reinicia el servidor», «para el servidor», «cierra JARVIS», «apágate» (cierra todo) |
| Memoria | «recuerda que mi hermana se llama Ana», «qué recuerdas de Ana», «olvida Ana» |
| Tareas | «apunta la tarea comprar pan», «qué tareas tengo» |
| Cámara | «activa cámara», «qué ves», «desactiva cámara» |
| Internet | «busca en internet el tiempo en Bilbao» |
| Correo | «lee mi correo», «busca correos de Marta» |
| Imágenes | «crea una imagen de un faro de noche» |
| Teléfono Android | «mira el móvil», «abre WhatsApp en el móvil», «toca Enviar en el móvil» |
| Interfaz | «abre el panel de memoria», «cierra todos los paneles», «modo privacidad» |
| Rutinas | «rutina buenos días», «todos los días a las 8 lee mi correo», «recuérdame llamar a Ana a las 17:30», «pausa la rutina buenos días» |
| Agentes | «pide a Claude que resuma este proyecto», «estado de Hermes» |
| Conversaciones | «nueva conversación», «guarda esta conversación», «abre la conversación sobre el viaje», «qué conversaciones tengo» |
| T3 Code | «pide a T3 Code que revise las pruebas», «hilos de T3 Code», «cómo va el hilo pruebas de T3 Code», «dile al hilo pruebas de T3 Code que siga» |

Lo que no encaja en una orden fija lo interpreta la IA, que puede usar las mismas funciones.

Con la cámara encendida: mano abierta abre el menú, puño lo cierra, pinza pulsa o arrastra, mano en movimiento desplaza el panel activo, y separar o juntar las dos manos cambia su tamaño.

## Rutinas y automatizaciones

Una rutina es una lista de órdenes, las mismas que dirías en voz alta, una por línea. Además, «di...» lee un texto y «espera 10 segundos» hace una pausa. Se crean en el panel **Rutinas** o hablando, y empiezan:

- cuando lo pides;
- a una hora, un día suelto o los días de la semana que elijas;
- cada cierto número de minutos;
- al abrir JARVIS;
- al llegar un correo, si has conectado tu cuenta (se mira cada cinco minutos);
- al abrirse la ventana de un programa.

Solo funcionan con JARVIS abierto, y las horas que pasen con él cerrado no se recuperan. En el mismo panel puedes hacer que se abra al iniciar sesión en Windows. Cada rutina puede tener su propio nivel de supervisión.

## Supervisión

Tú decides en el panel **Supervisión** cuándo tiene que pedirte permiso. El indicador «Permisos» de arriba muestra siempre el nivel.

| Nivel | Qué pasa |
|---|---|
| Preguntar todo | Pregunta antes de cada función, también las inofensivas |
| Preguntar solo algunas cosas | El de fábrica. Pregunta antes de borrar, cerrar ventanas, olvidar, encargar trabajo a un agente, enviar mensajes, tocar el teléfono, pulsar o escribir en una ventana, apagar el ordenador o parar el servidor. Puedes cambiarlo función por función |
| Aceptar todo | No pregunta nunca |

Con «Aceptar todo», un malentendido de la IA o un texto malicioso en un correo o una página puede borrar archivos o enviar mensajes sin que lo veas antes. El nivel se cambia desde el panel o, confirmándolo en un terminal, con `jarvis-cli`: ni la voz ni la IA pueden hacerlo. Lo que pulsas tú en un panel se hace sin preguntar.

## Ajustes

**Configuración** reúne lo más habitual. **Todos los ajustes** los tiene todos, con un buscador, un filtro para ver solo los que has cambiado y un botón para devolver cada uno a su valor de fábrica.

- **Idioma**: español, inglés, euskera, gallego y catalán. Las órdenes fijas, como «abre la calculadora», solo existen en español; en los demás idiomas interpreta la IA lo que pides. La voz de fábrica habla español; hay otras en **Modelos locales**.
- **Aspecto**: oscuro, claro o el del sistema, y el color que quieras. El naranja queda para cuando JARVIS te atiende: te escucha, trabaja o te pregunta.

El panel **Ayuda** responde a lo más habitual y los **Tutoriales** te guían en tres primeros usos. También se abren hablando: «abre el panel de ayuda».

## Tus datos

El panel **Tus datos** tiene tus estadísticas, los permisos del sistema y la política de privacidad, y permite exportar una copia, importarla y borrarlo todo. Las claves no van en la copia. JARVIS no envía estadísticas a nadie: [qué guarda y qué sale de tu ordenador](PRIVACY.md).

## Versiones nuevas

JARVIS puede avisar cuando hay una versión nueva y enseñar qué trae. Pregunta a GitHub una vez al día como mucho, solo si lo aceptas. No descarga ni instala nada: tú decides.

Las versiones se llaman por año, mes y número dentro del mes, como `2026.12.1`. Las que terminan en `-nightly.1` son de prueba.

## Conexiones

Todas son opcionales y se configuran en el panel **Conexiones**, salvo la búsqueda, que ya viene lista.

| Conexión | Qué necesita | Límites |
|---|---|---|
| Búsqueda en Internet | Nada. Usa SearXNG, en su propio contenedor | Da títulos, resúmenes y direcciones; no abre las páginas |
| Correo | Servidor IMAP y contraseña de aplicación | Solo lee la bandeja de entrada. Outlook.com no admite contraseñas y no funciona |
| Imágenes | Clave de OpenAI, Gemini o xAI | De pago. Se guardan en Imágenes\JARVIS |
| Manejar otras ventanas | Windows, o Linux con X11 o Wayland. En Wayland, el escritorio pide permiso para usar el teclado | Usa los nombres que cada programa da a sus botones: los juegos y los que dibujan los suyos no los dan. No escribe contraseñas, ni maneja terminales o programas abiertos como administrador |
| Teléfono Android | `adb` en el ordenador y la depuración USB activada | Escribe solo texto sin acentos. No funciona con iPhone |
| Voz de ElevenLabs | Clave y créditos | Apagada de fábrica. Si falla, JARVIS avisa y sigue con Piper |

## Modelos locales

El panel **Modelos locales** cambia lo que funciona en tu ordenador, sin reiniciar nada:

- **Inteligencia**: los modelos de Ollama, LM Studio, llama.cpp y vLLM que tengas, juntos. Los de Ollama se descargan y se borran desde ahí. Si uno no admite herramientas, el panel lo dice: conversa, pero no usa las funciones de JARVIS.
- **Oído**: cuatro tamaños de Whisper, de 32 a 574 MB.
- **Voz**: voces de Piper en español, catalán e inglés. No hay ninguna en euskera ni en gallego que funcione con esta versión de Piper.

Con `jarvis-cli options` se elige entre los que ya están descargados.

## Otros motores de IA

En **Inteligencia artificial** puedes cambiar de motor. En tu equipo: Ollama, LM Studio, llama.cpp y vLLM. Externos, con tu propia clave: Claude, OpenAI, Gemini, OpenRouter, Groq, Mistral, DeepSeek, xAI y cualquier servidor compatible con OpenAI. Con **Claude Code (tu sesión)** o **Codex (tu sesión)** el cerebro es el programa que ya tienes instalado, sin clave aparte; tarda más y no puede usar las funciones de JARVIS, aunque las órdenes directas siguen funcionando.

Un motor externo recibe la conversación, los recuerdos relacionados y los resultados de las funciones que use, y suele ser de pago. La clave se guarda en el Administrador de credenciales de Windows y solo se envía al servidor para el que la escribiste. El modelo predeterminado de Claude, Claude Opus 5.6, exige que Anthropic conserve los datos 30 días.

## Hermes y Moltbot

Moltbot se llama ahora OpenClaw; JARVIS entiende los dos nombres. Con Hermes Agent u OpenClaw instalados en Windows puedes:

- **Usarlos como motor.** Hermes: `API_SERVER_ENABLED=true` y `API_SERVER_KEY` en `~/.hermes/.env`, y `hermes gateway`. OpenClaw: activa `gateway.http.endpoints.chatCompletions.enabled`. Pega la clave o el token en el panel.
- **Encargarles tareas** y consultar su estado, habilidades y tareas programadas (y los destinos de mensajes, en Hermes) desde el panel **Agentes** o hablando.
- **Enviar mensajes** por los canales que tengan conectados: Telegram, WhatsApp, Discord, Slack...

Hermes y OpenClaw aplican sus propios permisos. Lo que configures en ellos manda sobre el interruptor de JARVIS.

## Claude Code, Codex y otros agentes

JARVIS detecta los que tengas instalados y con la sesión iniciada: Claude Code, Codex, OpenCode, Gemini CLI, GitHub Copilot CLI, Aider y Grok CLI. Trabajan en la carpeta que elijas en el panel **Agentes** (por defecto, `JARVIS` en tu carpeta personal) y empiezan en modo de solo lectura. El interruptor «Pueden modificar archivos» les permite escribir.

## Hilos

El panel **Hilos** reúne tus conversaciones con JARVIS y los hilos de T3 Code.

Cada conversación es un hilo aparte: la IA solo recuerda lo hablado en el que está abierto. Se olvidan al volver a abrir JARVIS, menos las que marques con **Conservar**. Si prefieres guardarlas todas, activa «Conservar todas las conversaciones en el disco» en Todos los ajustes.

Con [T3 Code](https://t3.codes) instalado y abierto, el panel muestra los hilos de la carpeta de trabajo de los agentes, cómo van y sus mensajes. Desde ahí puedes contestar, empezar uno nuevo o abrirlo en T3 Code. El trabajo sigue en T3 Code aunque cierres JARVIS. La primera vez, JARVIS añade esa carpeta a T3 Code como proyecto, y T3 Code necesita un modelo por defecto en sus ajustes. Los permisos son los de T3 Code: puede cambiar archivos sin preguntar, aunque el interruptor de JARVIS esté apagado.

## Ahorrar contexto con Headroom

Opcional. Con Python instalado: `pip install "headroom-ai[proxy]"` y `headroom proxy --port 8787`. Escribe `http://localhost:8787` en **Configuración > Compresión con Headroom**. Los resultados largos se comprimen conservando errores y datos atípicos. Si el servicio no responde, JARVIS los recorta y sigue.

## Desarrollo

Requiere Node 24, Rust y Docker. En Windows, además, las herramientas de C++ de Visual Studio.

```
npm ci
npm run setup      # descarga MediaPipe
npm run dev        # abre la aplicación y arranca los contenedores
npm test           # pruebas; con node infra/engines.mjs antes, también con Whisper y Piper reales
npm run build && cargo test --manifest-path src-tauri/Cargo.toml
npm run e2e        # maneja la interfaz completa en Chrome, con el núcleo real; la parte de voz necesita node infra/engines.mjs antes
npm run dist       # instalador, en src-tauri/target/release/bundle/nsis
```

La arquitectura, las decisiones y **qué está probado y qué no** están en [docs/TECNICA.md](docs/TECNICA.md). Si quieres colaborar, lee [CONTRIBUTING.md](CONTRIBUTING.md) y el [código de conducta](CODE_OF_CONDUCT.md). Los fallos de seguridad, en privado: [SECURITY.md](SECURITY.md).

## Firma de código (Code signing policy)

Los instaladores todavía no están firmados. El proyecto pedirá la firma gratuita de SignPath para software libre cuando haya publicado su primera versión. Si la conceden: Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- Quien confirma y revisa cambios (committers and reviewers): [ChoiceZero](https://github.com/ChoiceZero)
- Quien aprueba cada firma (approvers): [ChoiceZero](https://github.com/ChoiceZero)
- Privacidad (privacy policy): [PRIVACY.md](PRIVACY.md)

Solo se firmarán las versiones normales, creadas por GitHub Actions a partir de este repositorio. Las de prueba, no.

## Licencia

[GPL-3.0-or-later](LICENSE): puedes usarlo, cambiarlo y compartirlo, y lo que publiques a partir de él tiene que ser libre también. Lo que JARVIS usa de otros proyectos está en [THIRD_PARTY.md](THIRD_PARTY.md), y los textos completos, en el panel **Acerca de**.

## Apoyar el proyecto

JARVIS es gratis. Si te sirve, puedes apoyarlo en [GitHub Sponsors](https://github.com/sponsors/ChoiceZero) o en [Buy Me a Coffee](https://buymeacoffee.com/choicezero).

## Colaboradores

- [ChoiceZero](https://github.com/ChoiceZero)
- [markel2547](https://github.com/markel2547)

Made with ❤️ in the Basque Country, Spain
