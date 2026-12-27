# Componentes de terceros

JARVIS usa estos programas y modelos sin modificar. MediaPipe viene en el instalador; Whisper, Piper y las voces se descargan al preparar el contenedor. `scripts/setup.mjs` e `infra/engines.mjs` fijan la versión y la suma SHA-256 de cada uno. Las imágenes de Docker se descargan de sus autores.

| Componente | Uso | Licencia | Origen |
|---|---|---|---|
| whisper.cpp b5907 | Reconocimiento de voz | MIT | https://github.com/ggml-org/whisper.cpp |
| Modelo Whisper `base` (cuantizado q5_1) | Reconocimiento de voz | MIT | https://huggingface.co/ggerganov/whisper.cpp |
| Piper 2023.11.14-2 | Síntesis de voz | MIT | https://github.com/rhasspy/piper |
| espeak-ng (dentro de Piper) | Pronunciación | GPL-3.0-or-later | https://github.com/rhasspy/espeak-ng |
| ONNX Runtime (dentro de Piper) | Ejecución de la voz | MIT | https://github.com/microsoft/onnxruntime |
| Voz es_ES-davefx-medium | Voz de JARVIS | Datos CC0 | https://huggingface.co/rhasspy/piper-voices |
| Voz es_MX-ald-medium | Voz alternativa | Datos Unlicense | https://huggingface.co/rhasspy/piper-voices |
| MediaPipe Hand Landmarker | Reconocimiento de manos | Apache-2.0 | https://ai.google.dev/edge/mediapipe |
| Tauri 2 y otras bibliotecas de Rust | Aplicación de escritorio | MIT, Apache-2.0 y otras; la lista está en `src-tauri/Cargo.lock` | https://tauri.app |
| WebView2 | Interfaz | Propia de Microsoft; viene con Windows | https://developer.microsoft.com/microsoft-edge/webview2 |
| Node.js y Debian (imagen `node`) | Contenedor del núcleo | MIT y otras | https://hub.docker.com/_/node |
| Ollama (imagen `ollama/ollama`) | Modelos de IA | MIT | https://github.com/ollama/ollama |
| SearXNG (imagen `searxng/searxng`) | Búsqueda en Internet | AGPL-3.0-or-later | https://github.com/searxng/searxng |

Piper y SearXNG se ejecutan como programas aparte: sus licencias GPL y AGPL se aplican a ellos, no al código de JARVIS. Su código fuente está en los enlaces anteriores.

Las licencias de las bibliotecas de JavaScript se generan al compilar, en `infra/licencias.md` y `out/web/licencias.md`, y viajan con la aplicación. Los textos de las bibliotecas de Rust todavía no se incluyen; habría que añadirlos antes de publicar el instalador.
