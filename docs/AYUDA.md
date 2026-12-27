# Ayuda

## Qué puedo pedirle

Abrir programas, carpetas y archivos, manejar ventanas, recordar datos y tareas, buscar en Internet, leer el correo, crear imágenes, usar un teléfono Android y encargar trabajo a agentes como Claude Code o Codex. El panel Herramientas tiene la lista completa.

El correo, las imágenes, el teléfono y los agentes necesitan que los configures antes, en Conexiones y Agentes.

## JARVIS no me oye

- Mira el indicador «Micrófono», arriba. Si dice «Apagado», enciéndelo en Ajustes o sal del modo privacidad.
- Si dice «Error», otro programa puede estar usando el micrófono, o Windows no da permiso. El panel Estado general dice cuál es el problema.
- Si está activo y no responde, di «Jarvis» separado del resto, o sube la sensibilidad en Ajustes.
- El botón del micrófono, abajo, sirve para hablar sin decir «Jarvis».

## La IA aparece sin conexión

Las órdenes directas, como abrir programas o rutinas, funcionan sin IA. Para lo demás, abre el panel Inteligencia artificial: dice qué falta y permite descargar un modelo o elegir otro motor.

## No se prepara la infraestructura

JARVIS necesita Docker Desktop abierto. Ábrelo, espera a que termine de arrancar y pulsa **Reintentar**. La primera vez descarga varios gigas; con una conexión lenta tarda más.

## Usar el teclado

- El tabulador recorre botones y paneles.
- Con el título de un panel seleccionado, las flechas lo mueven. Con la esquina inferior derecha seleccionada, cambian su tamaño.
- Cuando JARVIS pide permiso, Escape responde que no.

## Cambiar de idioma

Está en Ajustes, en Interfaz. El idioma que hablas se elige aparte, en Voz. Las órdenes directas solo existen en español; en los demás idiomas la IA interpreta lo que pides, así que necesita un modelo. La voz de Piper habla español.

## Volver a una conversación anterior

Están en el panel Hilos. Se olvidan al volver a abrir JARVIS, menos las que marques para conservar.

## No veo mis hilos de T3 Code

El panel Hilos muestra los de la carpeta de trabajo de los agentes, que se elige en el panel Agentes. T3 Code tiene que estar instalado y abierto. Los hilos que cierres en T3 Code no aparecen.

## Dónde están mis datos

Los recuerdos, las rutinas, los ajustes y las conversaciones que conserves están en un volumen de Docker llamado `jarvis_data`, en tu ordenador. Las claves, en el Administrador de credenciales de Windows. Desinstalar JARVIS no los borra.

## Parar JARVIS del todo

Al cerrar la ventana, los contenedores siguen en marcha para que la próxima vez abra antes. Puedes pararlos en Docker Desktop: el grupo se llama `jarvis`.
