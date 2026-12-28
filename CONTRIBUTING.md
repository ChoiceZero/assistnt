# Colaborar

Gracias por querer ayudar. Todo el mundo que participa acepta el [código de conducta](CODE_OF_CONDUCT.md).

- **Un fallo**: en JARVIS, **Acerca de > Informar de un fallo** abre una incidencia con la versión y el sistema ya escritos. Los de seguridad, en privado: [SECURITY.md](SECURITY.md).
- **Una idea grande**: abre antes una incidencia, para no trabajar en algo que no encaje.
- **Un cambio**: haz un «fork», una rama y un «pull request» contra `main`. Explica qué problema resuelve y cómo lo has comprobado.

## Preparar el proyecto

Necesitas Node 24, Rust y Docker. En Windows, además, las herramientas de C++ de Visual Studio. En Debian o Ubuntu, `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev` y `librsvg2-dev`.

```
npm ci
npm run setup
npm run dev
```

## Antes de enviar

```
npm run typecheck
npm test
npm run build && cargo test --manifest-path src-tauri/Cargo.toml
npm run e2e
```

`npm run e2e` necesita Chrome. `node infra/engines.mjs` descarga antes Whisper y Piper, que hacen falta para las pruebas de voz. `node tests/e2e/run.mjs pages` ejecuta una sola parte.

## Cómo está escrito

- Los textos para las personas y la documentación, en español, salvo el README, que está en inglés. El código y sus comentarios, en inglés. Un comentario explica el porqué, no lo que ya se lee.
- Solo lo necesario para resolver el problema: ni opciones ni dependencias por si acaso.
- Nada de botones sin función ni de datos inventados. Si algo no está probado, [docs/TECNICA.md](docs/TECNICA.md) lo dice.
- Una acción delicada tiene que pedir permiso (`ask` en `core/tools/catalog.ts`).
- Lo que no tiene por qué salir del ordenador no sale. Si añades una conexión, añádela también a [PRIVACY.md](PRIVACY.md) y al panel Seguridad.

## Traducir

El texto en español es la clave: en el código se escribe entre comillas invertidas con `t` delante. Las traducciones están en `shared/i18n/` (`en.json`, `eu.json`, `gl.json` y `ca.json`), y `{0}`, `{1}` marcan lo que se rellena. `npm test` dice qué falta y qué sobra. La ayuda, los tutoriales y la privacidad se traducen línea a línea en los mismos archivos.

Las traducciones actuales necesitan que las revise alguien que hable cada idioma. Corregir una frase es una colaboración estupenda para empezar.

## Licencia

Lo que envíes se publica con la misma licencia que el proyecto, [GPL-3.0-or-later](LICENSE).
