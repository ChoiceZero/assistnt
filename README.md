<img src="assets/icon.svg" width="64" height="64" alt="">

# J.A.R.V.I.S.

Asistente personal para Windows 10 y 11 con voz, memoria, control del escritorio y del teléfono, gestos con la mano e interfaz holográfica. La voz, la visión, la memoria y la IA funcionan en tu ordenador; solo sale algo a Internet si eliges un servicio externo, haces una búsqueda, lees el correo o le encargas algo a un agente que lo use. El panel **Seguridad** muestra en cada momento qué puede salir.

La aplicación es una ventana de Tauri. Todo lo que no necesita Windows (la IA, la voz, la memoria y el buscador) va aparte, en contenedores de Docker que ella misma arranca.

## Instalarlo

1. Instala [Docker Desktop](https://www.docker.com/products/docker-desktop/) y ábrelo una vez para aceptar sus condiciones. Es gratis para uso personal; las empresas grandes necesitan una licencia de pago.
2. Ejecuta `JARVIS_0.1.0_x64-setup.exe`. Cada ejecución correcta del flujo «Windows» en GitHub Actions lo deja como artefacto `instalador`. No está firmado, así que SmartScreen avisará: «Más información» y «Ejecutar de todas formas».
3. Abre JARVIS. La primera vez prepara los contenedores: descarga varios gigas y puede tardar varios minutos. Windows te preguntará si puede usar el micrófono y, cuando la enciendas, la cámara.
4. Ve a **Todos > Inteligencia artificial** y pulsa **Descargar** (`qwen2.5:3b`, 1,9 GB).

Ollama dentro de Docker usa el procesador. Si tienes una tarjeta gráfica y prefieres aprovecharla, instala [Ollama para Windows](https://ollama.com/download) y escribe `http://localhost:11434` como dirección en ese mismo panel.

Al cerrar la ventana los contenedores siguen en marcha. Para pararlos usa Docker Desktop: el grupo se llama `jarvis`. Ahí están también tus recuerdos, en el volumen `jarvis_data`; desinstalar JARVIS no los borra.

## Usarlo

Di «Jarvis» y la orden, o escríbela abajo.

| Para | Ejemplos |
|---|---|
| Programas y carpetas | «abre la calculadora», «abre descargas», «crea una carpeta llamada Viajes en documentos» |
| Archivos | «busca el archivo factura», «abre el archivo factura» |
| Ventanas | «qué ventanas hay abiertas», «minimiza la ventana», «cambia a paint», «cierra la ventana» |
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
| Preguntar solo algunas cosas | El de fábrica. Pregunta antes de borrar, cerrar ventanas, olvidar, encargar trabajo a un agente, enviar mensajes o tocar el teléfono. Puedes cambiarlo función por función |
| Aceptar todo | No pregunta nunca |

Con «Aceptar todo», un malentendido de la IA o un texto malicioso en un correo o una página puede borrar archivos o enviar mensajes sin que lo veas antes. El nivel solo se cambia desde el panel: ni la voz ni la IA pueden hacerlo. Lo que pulsas tú en un panel se hace sin preguntar.

## Ajustes

**Configuración** reúne lo más habitual. **Todos los ajustes** los tiene todos, con un buscador, un filtro para ver solo los que has cambiado y un botón para devolver cada uno a su valor de fábrica.

## Conexiones

Todas son opcionales y se configuran en el panel **Conexiones**, salvo la búsqueda, que ya viene lista.

| Conexión | Qué necesita | Límites |
|---|---|---|
| Búsqueda en Internet | Nada. Usa SearXNG, en su propio contenedor | Da títulos, resúmenes y direcciones; no abre las páginas |
| Correo | Servidor IMAP y contraseña de aplicación | Solo lee la bandeja de entrada. Outlook.com no admite contraseñas y no funciona |
| Imágenes | Clave de OpenAI, Gemini o xAI | De pago. Se guardan en Imágenes\JARVIS |
| Teléfono Android | `adb` en el ordenador y la depuración USB activada | Escribe solo texto sin acentos. No funciona con iPhone |
| Voz de ElevenLabs | Clave y créditos | Apagada de fábrica. Si falla, JARVIS avisa y sigue con Piper |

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
npm run e2e        # maneja la interfaz completa en Chrome, con el núcleo real
npm run dist       # instalador, en src-tauri/target/release/bundle/nsis
```

La arquitectura, las decisiones y **qué está probado y qué no** están en [docs/TECNICA.md](docs/TECNICA.md). Las licencias, en [THIRD_PARTY.md](THIRD_PARTY.md).

## Apoyar el proyecto

JARVIS es gratis. Si te sirve, puedes apoyarlo en [GitHub Sponsors](https://github.com/sponsors/ChoiceZero) o en [Buy Me a Coffee](https://buymeacoffee.com/choicezero).

## Colaboradores

- [ChoiceZero](https://github.com/ChoiceZero)
- [markel2547](https://github.com/markel2547)
