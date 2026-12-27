# Seguridad

## Avisar de un fallo

No abras una incidencia pública. Usa **Security > Report a vulnerability** en [este repositorio](https://github.com/ChoiceZero/assistnt/security/advisories/new): solo lo ve quien mantiene el proyecto.

Cuenta qué versión usas, cómo se reproduce y qué puede conseguir alguien con ello. No incluyas claves ni datos personales tuyos o de otros.

## Versiones con soporte

Solo la última publicada recibe arreglos. JARVIS no se actualiza solo: el panel **Acerca de** dice si hay una más nueva.

## Qué protege JARVIS y qué no

Está en [docs/TECNICA.md](docs/TECNICA.md#seguridad). Interesa sobre todo lo que permita usar el núcleo desde una página web, salir de las carpetas permitidas, ejecutar un programa que no está en la lista, leer una clave o saltarse una pregunta de permiso.

Que un texto malicioso convenza a la IA de pedir una acción es un límite conocido; que esa acción se haga sin preguntar, con la supervisión de fábrica, es un fallo.
