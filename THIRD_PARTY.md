# Componentes de terceros

El instalador incluye estos programas y modelos sin modificar. `scripts/setup.mjs` fija la versión y la suma SHA-256 de cada uno.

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
| Electron y Chromium | Ventana de la aplicación | MIT y otras | Los textos se instalan junto al programa |

Piper se ejecuta como un programa aparte: la GPL de espeak-ng se aplica a él, no al código de JARVIS. Su código fuente está en los enlaces anteriores.

Las licencias de las bibliotecas de JavaScript se generan al compilar, en `out/main/licencias.md` y `out/renderer/licencias.md`, y viajan dentro de la aplicación.
