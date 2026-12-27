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
| Paneles, ratón, teclado | Sí | Sí | Pendiente |
| Abrir programas y gestionar ventanas de Windows | Sí | Pendiente: lo comprueba el flujo «Windows» | Pendiente |
| Instalador de Windows | Sí | Pendiente: lo comprueba el flujo «Windows» | Pendiente |
| Enviar a la papelera | Sí | Permisos y rutas; no la papelera real de Windows | Pendiente |
| Motores externos y otros motores locales | Sí | Los tres protocolos contra servidores simulados | Pendiente: ninguno con una cuenta real |
| Claude Code y OpenCode | Sí | Sí, ejecuciones reales en Linux | Pendiente |
| Codex, Gemini CLI, Copilot, Aider, Grok | Sí, según su documentación | Con programas simulados | Pendiente |
| Hermes y OpenClaw (Moltbot) | Sí, según su documentación | Con programas simulados | Pendiente |
| Headroom | Sí | Compresión real comprobada a mano (28 135 a 111 tokens en un registro de prueba, conservando el error); caída del servicio, automática | No aplica |

No está implementado: actualizaciones automáticas (eran opcionales y el repositorio es privado, así que una aplicación instalada no podría descargarlas), firma del instalador, respuestas palabra a palabra y reconocimiento de objetos o personas.

## Arquitectura

```
src/            Interfaz (React, Three.js). Sin acceso a Node
  voice/        Micrófono, detección de voz, reproducción
  vision/       Webcam y MediaPipe en un worker
  gestures/     De puntos de la mano a gestos, y de gestos a acciones
  holograms/    Núcleo 3D
  components/   Paneles
electron/
  preload/      Único puente: call(canal, ...) con lista cerrada, y onEvent
  main/         Ventana, permisos, canales, claves
  ai/           Motores, personalidad, bucle de herramientas, Headroom
  tools/        Catálogo de funciones y su validación
  windows/      Archivos, programas y ventanas
  agents/       Agentes de terminal
  voice/        Whisper y Piper como procesos aparte
  memory/       SQLite
shared/         Tipos, órdenes fijas, proveedores y ajustes, usados por ambos lados
```

Una orden hablada recorre este camino: detección de voz, Whisper, palabra de activación, órdenes fijas y, si ninguna encaja, la IA con herramientas. Toda función pasa por `Toolbox.check`, venga de una frase o de un modelo.

Para añadir una función basta una entrada en `electron/tools/catalog.ts`. Para añadir un motor, una en `shared/providers.ts`. Para añadir un agente, una en `electron/agents/agents.ts`.

### Protocolos de IA

Los 15 motores usan tres protocolos: el propio de Ollama, el compatible con OpenAI y el SDK oficial de Anthropic. A Hermes y OpenClaw, que ya son agentes completos, no se les ofrecen las herramientas de JARVIS.

En Claude, si un filtro de seguridad rechaza una petición, el servicio la pasa a otro modelo de Claude (`fallbacks: "default"`).

## Seguridad

- `contextIsolation` activo, `nodeIntegration` desactivado, `sandbox` activo, CSP sin conexiones externas. Cada mensaje comprueba su origen.
- Los programas salen de una lista cerrada; los tuyos solo se añaden desde el diálogo del sistema. Nunca se ejecuta texto de un modelo en una consola.
- Los archivos se limitan a tus carpetas personales, sin ocultas ni enlaces que salgan de ellas. No se abren ejecutables ni scripts como documentos.
- Borrar envía a la papelera. Las acciones delicadas piden permiso y, si no contestas en 55 segundos, la respuesta es no.
- La cámara arranca apagada y un aviso la señala mientras está encendida. El modo privacidad apaga cámara y micrófono.
- El audio se transcribe en el equipo y no se guarda. Los registros están en `%APPDATA%\jarvis\logs`.
- Las claves se cifran con el almacén de Windows y se atan al servidor para el que se escribieron.

Límite conocido: un agente con permiso para modificar archivos actúa con tu usuario. JARVIS le da una carpeta de trabajo, pero quien impone los límites es el propio agente.

## Cambios respecto a la especificación

- **Paneles en HTML con transformaciones 3D**, sobre el núcleo en Three.js, en vez de texturas dentro de la escena: el texto queda nítido y funcionan el teclado, los formularios y los lectores de pantalla.
- **Three.js sin React Three Fiber**: hay una sola escena.
- **SQLite integrado en Node** en vez de un módulo nativo: nada que compilar al instalar.
- **Detección de voz por energía** con ruido de fondo adaptable. En habitaciones muy ruidosas, un modelo como Silero sería mejor.
- **Whisper `base` cuantizado**: tarda unos 0,8 s por frase, frente a unos 3 s de `small`, y reconoció igual de bien la palabra de activación en las pruebas. En una tanda de 40 frases de Piper acertó 39. Las órdenes fijas casi bien oídas se corrigen (`repair` en `shared/commands.ts`).
- **La voz no lleva la palabra de activación en un detector aparte**: se transcribe cada frase en local y se busca «Jarvis» al principio.

## Rendimiento medido

En un portátil Linux con gráfica Intel UHD 630, sin pantalla: manos analizadas entre 8 y 22 veces por segundo, con 40 a 110 ms de latencia. En una sola medición, MediaPipe fue más rápido en CPU (73 ms) que en esa gráfica (109 ms); JARVIS usa la gráfica si hay una real. En Windows no se ha medido.

## Pruebas

- `npm test`: lógica, protocolos, permisos y archivos; en Windows, además, una ventana real. Incluye una conversación de Piper con Whisper si se ejecutó `npm run setup`.
- `npm run e2e`: cuatro partes en paralelo sobre la aplicación completa: `desk`, `voice`, `hands` y `brain`. Esta última se omite, y lo dice, si no hay Ollama. `node tests/e2e/run.mjs voice` ejecuta una sola.
- `JARVIS_EXE=ruta` hace lo mismo con una copia instalada.

## Problemas frecuentes

| Síntoma | Qué hacer |
|---|---|
| «Ollama está instalado pero parado» | **Iniciar** en el panel Inteligencia artificial |
| No responde a «Jarvis» | Mira el nivel del micrófono en Configuración y sube la sensibilidad. Comprueba Windows > Privacidad > Micrófono |
| «Otra aplicación está usando la cámara» | Cierra la videollamada u otra aplicación que la use |
| Un agente termina con error de sesión | Ábrelo una vez en una terminal e inicia sesión |
