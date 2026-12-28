# Ayuda

## Qué puedo pedirle

Abrir programas, carpetas y archivos, manejar ventanas y lo que hay dentro, apagar el ordenador, recordar datos y tareas, buscar en Internet, leer el correo, crear imágenes, usar un teléfono Android y encargar trabajo a agentes como Claude Code o Codex. El panel Herramientas tiene la lista completa.

El correo, las imágenes, el teléfono y los agentes necesitan que los configures antes, en Conexiones y Agentes.

## Los programas que abro se ven en grande

El navegador, el correo, las carpetas y los demás programas aparecen dentro del panel Ventanas, en el centro. Son los de siempre, con tus sesiones y tus archivos. Con varios abiertos, elige arriba cuál ver.

**Sacar del panel** devuelve la ventana a su sitio normal. Para que no aparezcan ahí nunca, quita «Mostrar dentro de JARVIS los programas que abre» en Todos los ajustes. Los que se abren como administrador, como el Administrador de tareas, se quedan fuera: Windows no deja moverlos.

En Linux esto funciona con X11 y con KDE Plasma 6. GNOME y otros escritorios con Wayland no dejan que un programa maneje las ventanas de otro: allí cada programa se abre en su sitio de siempre.

## Abrir, instalar y quitar programas

JARVIS abre cualquier programa instalado: di «abre» o «cierra» y su nombre. Si no está en tu lista de programas autorizados, pregunta antes. El panel Programas los enseña todos, y ahí se abren con un botón.

En ese panel, o pidiéndolo, también los instala, los actualiza y los quita. Usa winget en Windows, y Flatpak o Snap en Linux, si los tienes. Busca primero el programa: para lo demás hace falta su identificador exacto. Al instalar uno aceptas las condiciones de su autor, y Windows o Linux pueden pedirte la contraseña o tu permiso.

## Usar los programas por mí

JARVIS lee los nombres de los botones, los campos y los enlaces de la ventana que tienes delante, y usa el ratón y el teclado. Prueba:

- «mira la pantalla», para saber qué ve.
- «pulsa Guardar», o «pulsa Archivo > Guardar» para un menú.
- «escribe hola en la ventana» y «pulsa Ctrl+S».

Con un modelo de IA también puedes pedirle varios pasos seguidos. Pide permiso antes de cada uno; para que no lo haga, cambia «Pulsar o escribir en una ventana» en el panel Supervisión. Si se queda a medias, sube «Herramientas seguidas como mucho» en Todos los ajustes.

No escribe en campos de contraseña, ni maneja ventanas de comandos o programas abiertos como administrador. Los juegos y los programas que dibujan sus propios botones no dicen cómo se llaman, así que no los ve.

En Linux, la primera vez activa la accesibilidad de tu sesión, que es como los programas dicen lo que muestran. Si un navegador ya estaba abierto y no lo encuentra, ciérralo y vuelve a abrirlo. Con Wayland, el escritorio te pregunta si puede usar el teclado la primera vez que le hace falta, y otra vez cada vez que abres JARVIS. Algún programa puede no avisar de que un campo es de contraseña, así que no le dictes ninguna.

## Apagar o suspender el ordenador

Di «apaga el ordenador», o reinicia, suspende, hiberna o bloquea, o usa los botones del panel Escritorio. Salvo al bloquear, hay 15 segundos para cambiar de idea: di «para» o pulsa **Cancelar**.

Con «a las 23:30 apaga el ordenador» se guarda una rutina, que a esa hora te pide permiso. Para que apague sin preguntar, cambia la supervisión de esa rutina en el panel Rutinas.

## Las órdenes con «/»

Escribe «/» donde das las órdenes y aparece la lista: elige con las flechas y pulsa Intro. Son las mismas en todos los idiomas y funcionan sin IA. Por ejemplo:

- «/panel memoria» abre un panel y «/mode visión» cambia de modo.
- «/options voz» enseña los ajustes de la voz y «/options set voice.rate 1.2» cambia uno.
- «/status» dice qué está en marcha.

También puedes pedírselo a la IA con tus palabras. Pide permiso antes de cambiar un ajuste. La supervisión, los motores y las direcciones a los que van tus datos, conservar todas las conversaciones y el control de la cámara por órdenes solo los cambias tú, en los paneles.

## Enseñarle a hacer algo a mi manera

Una habilidad son instrucciones guardadas para un tipo de tarea. Créala en el panel Habilidades, abre ahí un archivo `SKILL.md` o pídesela: «guarda una habilidad que resuma mi semana en tres frases». Antes de guardarla te la enseña.

La IA la usa cuando encaja con lo que pides. Para usarla tú, escribe «/» y su nombre; con un agente como motor, por ejemplo Claude Code, es la única forma. De un `SKILL.md` solo se usa el texto: los programas que lo acompañen no se ejecutan.

## Los plugins de Claude Code, Codex y otros agentes

Se ven, se instalan y se quitan en el panel Habilidades, o pidiéndolo: «instala el plugin tal en Claude Code». Amplían lo que hace ese agente cuando le encargas algo, no lo que hace JARVIS. Un plugin es código de otra persona: instala solo los de un origen del que te fíes.

## JARVIS no me oye

- Mira el indicador «Micrófono», arriba. Si dice «Apagado», enciéndelo en Ajustes o sal del modo privacidad.
- Si dice «Error», otro programa puede estar usando el micrófono, o Windows no da permiso. El panel Estado general dice cuál es el problema.
- Si está activo y no responde, di «Jarvis» separado del resto, o sube la sensibilidad en Ajustes.
- El botón del micrófono, abajo, sirve para hablar sin decir «Jarvis».

## La IA aparece sin conexión

Las órdenes directas, como abrir programas o rutinas, funcionan sin IA. Para lo demás, abre el panel Inteligencia artificial: dice qué falta y permite descargar un modelo o elegir otro motor.

## Cambiar de modelo o de voz

El panel Modelos locales tiene los modelos de tu ordenador: los que piensan, los que oyen y los que hablan. Descarga el que quieras y pulsa **Usar**. El cambio vale desde la siguiente frase; la primera tarda más, mientras se carga.

Si uno nuevo no va bien, vuelve a **Usar** el anterior. Para borrar el que está en uso, elige antes otro.

## No se prepara la infraestructura

JARVIS necesita Docker Desktop abierto. Ábrelo, espera a que termine de arrancar y pulsa **Reintentar**. La primera vez descarga varios gigas; con una conexión lenta tarda más.

## Usar el teclado

- El tabulador recorre botones y paneles.
- Con el título de un panel seleccionado, las flechas lo mueven. Con la esquina inferior derecha seleccionada, cambian su tamaño.
- Cuando JARVIS pide permiso, Escape responde que no.

## Cambiar de idioma

Está en Ajustes, en Interfaz. El idioma que hablas se elige aparte, en Voz. Las órdenes directas solo existen en español; en los demás idiomas la IA interpreta lo que pides, así que necesita un modelo. La voz de fábrica habla español; en el panel Modelos locales hay otras.

## Volver a una conversación anterior

Están en el panel Hilos. Se olvidan al volver a abrir JARVIS, menos las que marques para conservar.

## No veo mis hilos de T3 Code

El panel Hilos muestra los de la carpeta de trabajo de los agentes, que se elige en el panel Agentes. T3 Code tiene que estar instalado y abierto. Los hilos que cierres en T3 Code no aparecen.

## Dónde están mis datos

Los recuerdos, las rutinas, las habilidades, los ajustes y las conversaciones que conserves están en un volumen de Docker llamado `jarvis_data`, en tu ordenador. Las claves, en el Administrador de credenciales de Windows o, en Linux, en el llavero de tu escritorio. Desinstalar JARVIS no los borra.

## Parar JARVIS del todo

Al cerrar la ventana, el servidor sigue en marcha para que la próxima vez abra antes. Para cerrarlo todo, di «apágate» o pulsa **Cerrar JARVIS y parar todo** en el panel Estado general. Ahí también puedes parar o reiniciar solo el servidor.

Desde un terminal, `jarvis-cli stop`, `start`, `restart` y `status` hacen lo mismo.
