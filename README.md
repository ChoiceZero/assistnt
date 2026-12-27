<img src="assets/icon.svg" width="64" height="64" alt="">

# J.A.R.V.I.S.

Asistente personal para Windows 10 y 11 con voz, memoria, control del escritorio, gestos con la mano e interfaz holográfica. La voz, la visión, la memoria y la IA funcionan en tu ordenador; solo sale algo a Internet si eliges un motor externo o le encargas algo a un agente que lo use.

## Instalarlo

1. Ejecuta `JARVIS-Setup-0.1.0.exe`. Cada ejecución correcta del flujo «Windows» en GitHub Actions lo deja como artefacto `instalador`. No está firmado, así que SmartScreen avisará: «Más información» y «Ejecutar de todas formas».
2. Instala Ollama desde [ollama.com/download](https://ollama.com/download).
3. Abre JARVIS, ve a **Paneles > Inteligencia artificial** y pulsa **Descargar** (`qwen2.5:3b`, 1,9 GB). También puedes hacerlo en una terminal: `ollama pull qwen2.5:3b`.

Sin Ollama siguen funcionando la voz, la cámara, los gestos, la memoria y las órdenes de escritorio.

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
| Interfaz | «abre el panel de memoria», «modo privacidad» |
| Agentes | «pide a Claude que resuma este proyecto», «estado de Hermes» |

Lo que no encaja en una orden fija lo interpreta la IA, que puede usar las mismas funciones. Borrar, cerrar ventanas, olvidar, encargar trabajo a un agente y enviar mensajes piden siempre tu permiso.

Con la cámara encendida: mano abierta abre el menú, puño lo cierra, pinza pulsa o arrastra, mano en movimiento desplaza el panel activo, y separar o juntar las dos manos cambia su tamaño.

## Otros motores de IA

En **Inteligencia artificial** puedes cambiar de motor. En tu equipo: Ollama, LM Studio, llama.cpp y vLLM. Externos, con tu propia clave: Claude, OpenAI, Gemini, OpenRouter, Groq, Mistral, DeepSeek, xAI y cualquier servidor compatible con OpenAI.

Un motor externo recibe la conversación, los recuerdos relacionados y los resultados de las funciones que use, y suele ser de pago. La clave se guarda cifrada por Windows y solo se envía al servidor para el que la escribiste. El modelo predeterminado de Claude, Claude Opus 5.6, exige que Anthropic conserve los datos 30 días.

## Hermes y Moltbot

Moltbot se llama ahora OpenClaw; JARVIS entiende los dos nombres. Con Hermes Agent u OpenClaw instalados en Windows puedes:

- **Usarlos como motor.** Hermes: `API_SERVER_ENABLED=true` y `API_SERVER_KEY` en `~/.hermes/.env`, y `hermes gateway`. OpenClaw: activa `gateway.http.endpoints.chatCompletions.enabled`. Pega la clave o el token en el panel.
- **Encargarles tareas** y consultar su estado, habilidades y tareas programadas (y los destinos de mensajes, en Hermes) desde el panel **Agentes** o hablando.
- **Enviar mensajes** por los canales que tengan conectados: Telegram, WhatsApp, Discord, Slack...

Hermes y OpenClaw aplican sus propios permisos. Lo que configures en ellos manda sobre el interruptor de JARVIS.

## Claude Code, Codex y otros agentes

JARVIS detecta los que tengas instalados y con la sesión iniciada: Claude Code, Codex, OpenCode, Gemini CLI, GitHub Copilot CLI, Aider y Grok CLI. Trabajan en la carpeta que elijas en el panel **Agentes** (por defecto, `JARVIS` en tu carpeta personal) y empiezan en modo de solo lectura. El interruptor «Pueden modificar archivos» les permite escribir.

## Ahorrar contexto con Headroom

Opcional. Con Python instalado: `pip install "headroom-ai[proxy]"` y `headroom proxy --port 8787`. Escribe `http://127.0.0.1:8787` en **Configuración > Compresión con Headroom**. Los resultados largos se comprimen conservando errores y datos atípicos. Si el servicio no responde, JARVIS los recorta y sigue.

## Desarrollo

Requiere Node 24 y Windows x64 (o Linux x64 para desarrollar).

```
npm ci
npm run setup      # descarga los motores de voz y visión (~250 MB)
npm run dev
npm test           # pruebas, con Whisper y Piper reales
npm run e2e        # maneja la aplicación completa
npm run dist       # instalador en dist/, solo en Windows
```

La arquitectura, las decisiones y **qué está probado y qué no** están en [docs/TECNICA.md](docs/TECNICA.md). Las licencias, en [THIRD_PARTY.md](THIRD_PARTY.md).
