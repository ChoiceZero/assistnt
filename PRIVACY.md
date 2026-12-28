# Privacidad

JARVIS no tiene servidores propios ni cuentas, y quienes lo desarrollan no reciben ningún dato tuyo. No hay publicidad, estadísticas de uso ni avisos de errores automáticos. Este texto describe lo que hace el programa.

## Qué guarda y dónde

- En un volumen de Docker de tu ordenador, `jarvis_data`: los recuerdos y tareas que le pides guardar, las rutinas, las habilidades, los ajustes, las últimas mil acciones con su resultado y cuántas órdenes das cada día. También los modelos de voz que descargues.
- En el Administrador de credenciales de Windows, o en el llavero de tu escritorio en Linux: las claves y contraseñas que escribes. Cada una se envía solo a su servidor.
- En la carpeta de datos de la aplicación: los programas autorizados, la carpeta de trabajo de los agentes, los últimos ajustes de pantalla y si permitiste el micrófono y la cámara.
- En el registro de Docker, hasta diez megas: errores técnicos, que pueden incluir parte de un mensaje de error.
- Las conversaciones se olvidan al volver a abrir JARVIS. Solo se guardan en ese volumen las que marques para conservar en el panel Hilos, o todas si activas ese ajuste.

## Micrófono y cámara

- Con el micrófono encendido, lo que se oye se convierte en texto en tu ordenador. Si no va dirigido a «Jarvis», se olvida. El sonido no se guarda.
- La cámara está apagada hasta que la enciendes. La imagen se analiza en tu ordenador para reconocer las manos. No se guarda ni se envía.
- El modo privacidad apaga los dos. En el panel Tus datos se ven los permisos del sistema.

## Qué sale de tu ordenador

Con los ajustes de fábrica, solo salen las búsquedas que pides y las descargas. Lo demás ocurre únicamente si lo eliges:

- Búsquedas en Internet: el texto de la búsqueda llega, desde tu conexión, a los buscadores que consulta SearXNG.
- Motor de IA externo: la conversación, los recuerdos relacionados, tus habilidades y los resultados de las funciones van al proveedor que elijas.
- Compresión con Headroom: si un resultado es largo, la conversación entera, también tus habilidades, pasa antes por el servidor que hayas escrito en los ajustes.
- Agentes, como Claude Code, Codex o T3 Code: reciben la tarea y los archivos que lean, y aplican las condiciones de su proveedor. T3 Code guarda sus hilos por su cuenta.
- Plugins y habilidades de los agentes: cuando los buscas o los instalas, el agente los descarga de su origen, que ve la dirección IP de tu conexión.
- Programas: al buscarlos, instalarlos o actualizarlos, winget, Flatpak o Snap se conectan a sus servidores, que pueden ver lo que pides y la dirección IP de tu conexión.
- Correo: JARVIS se conecta a tu servidor para leer. Si usas un motor externo, los correos leídos también le llegan.
- Imágenes: la descripción va al proveedor que elijas.
- Voz de ElevenLabs: recibe todo lo que JARVIS dice en voz alta.
- Mensajes enviados por Hermes u OpenClaw: van por el canal que tengas conectado.
- Aviso de versiones nuevas: GitHub ve la dirección IP de tu conexión, una vez al día como mucho.
- Instalar o actualizar con `jarvis-cli`: la versión se descarga de GitHub, que ve la dirección IP de tu conexión.
- Informar de un fallo: abre GitHub en tu navegador con la versión, el sistema y el tipo del último error. No se envía hasta que tú lo publicas, y es público.
- Descargas: los contenedores y los modelos vienen de Docker Hub, Debian, GitHub, Hugging Face y Ollama, que ven tu dirección IP.

Docker Desktop, Windows y WebView2 son programas de otras empresas y tienen sus propias condiciones. El panel Seguridad muestra qué puede salir ahora mismo.

## Durante cuánto tiempo

Los datos se quedan hasta que los borras. Desinstalar JARVIS no los elimina: usa antes **Borrar todos mis datos** en el panel Tus datos. Borrar a mano el volumen `jarvis_data` en Docker Desktop quita lo que guarda el servidor, pero no las claves, los programas autorizados ni la carpeta de trabajo, que están en tu ordenador. Los archivos de la carpeta de trabajo no se borran nunca solos: mira en Configuración cuál es antes de borrar los datos. El registro de los contenedores puede conservar mensajes de error: se va al borrar los contenedores de `jarvis` en Docker Desktop. Lo que ya hayas enviado a un servicio externo se rige por sus condiciones.

## Tus opciones

En el panel Tus datos puedes ver las estadísticas, exportar una copia, importarla y borrarlo todo. En el panel Memoria puedes corregir o borrar cada recuerdo.
