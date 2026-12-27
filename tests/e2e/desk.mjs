import { existsSync, rmdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { check, finish, launch, profile, shots, step, until } from './app.mjs'

const data = profile()
const flags = ['--use-fake-device-for-media-stream']
let { app, page, errors } = await launch(data, flags)
// The fake microphone beeps: keep it out of these checks.
await page.evaluate(() => window.jarvis.call('settings:patch', { voice: { wakeEnabled: false } }))

const order = async (text) => {
  await page.fill('.command input', text)
  await page.press('.command input', 'Enter')
}
/** Sends an order and returns JARVIS's next message. */
const ask = async (text, ms = 15_000) => {
  const before = await page.locator('.chat .jarvis').count()
  await order(text)
  await until(async () => (await page.locator('.chat .jarvis').count()) > before, `sin respuesta a «${text}»`, ms)
  return page.locator('.chat .jarvis').last().innerText()
}

await step('el proceso de la interfaz está aislado', async () => {
  const r = await page.evaluate(async () => ({
    node: typeof globalThis.require, process: typeof globalThis.process, keys: Object.keys(window.jarvis),
    bad: await window.jarvis.call('shell:exec', 'x').then(() => 'pasa', () => 'rechazado'),
    net: await fetch('https://example.com').then(() => 'pasa', () => 'bloqueado'),
    escape: (await fetch('app://jarvis/..%2f..%2fpackage.json')).status,
  }))
  check(r.node === 'undefined' && r.process === 'undefined', 'Node visible en la interfaz')
  check(r.keys.join() === 'call,onEvent' && r.bad === 'rechazado', 'canales de más')
  check(r.net === 'bloqueado', 'la interfaz puede salir a Internet')
  check(r.escape === 403 || r.escape === 404, `se puede leer fuera de la interfaz: ${r.escape}`)
})
await step('la cámara está apagada al iniciar', async () => {
  check(await page.locator('.indicator', { hasText: 'Cámara' }).innerText().then((t) => t.includes('Apagada')), 'cámara no apagada')
})
await step('memoria: guardar, duplicar, consultar, olvidar con permiso', async () => {
  check((await ask('recuerda que mi color favorito es el verde')).includes('verde'), 'no guarda')
  await ask('recuerda que mi color favorito es el verde')
  check((await ask('qué recuerdas de color')).split('verde').length === 2, 'recuerdo duplicado')
  await order('olvida color favorito')
  await page.waitForSelector('dialog.confirm')
  await page.click('dialog.confirm button:has-text("No")')
  await until(async () => (await page.locator('.chat .jarvis').last().innerText()).includes('Cancelado'), 'el no se ignora')
  check((await ask('qué recuerdas de color')).includes('verde'), 'se borró sin permiso')
})
await step('paneles: abrir, mover, redimensionar y cerrar con ratón y teclado', async () => {
  await ask('abre el panel de herramientas')
  await page.waitForTimeout(400) // the opening animation
  const p = page.locator('[data-panel=herramientas]')
  const a = await p.boundingBox()
  const h = await p.locator('header').boundingBox()
  await page.mouse.move(h.x + 60, h.y + 15)
  await page.mouse.down()
  await page.mouse.move(h.x - 140, h.y + 35, { steps: 5 })
  await page.mouse.up()
  const b = await p.boundingBox()
  check(b.x < a.x - 120, 'no se mueve')
  await p.locator('.grip').focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft')
  check((await p.boundingBox()).width < b.width - 40, 'no cambia de tamaño')
  check((await ask('cierra el panel')).includes('Herramientas'), 'cierra otro panel')
  check((await p.count()) === 0, 'no se cierra')
})
if (process.platform === 'win32') await step('Windows de verdad: abre una aplicación, la ve, la cierra con permiso y crea una carpeta', async () => {
  check((await ask('abre el bloc de notas')).includes('He abierto'), 'no abre')
  let list
  await until(async () => /notepad/i.test((list = await ask('qué ventanas hay abiertas', 30_000))), () => list, 60_000)
  await order('cierra la ventana notepad')
  await page.click('dialog.confirm button.danger', { timeout: 30_000 })
  await until(async () => (await page.locator('.chat .jarvis').last().innerText()).includes('He cerrado'), 'no la cierra', 30_000)
  const name = `jarvis-e2e-${process.pid}`
  await ask(`crea una carpeta llamada ${name}`)
  const path = join(await app.evaluate(({ app }) => app.getPath('desktop')), name)
  check(existsSync(path), 'la carpeta no existe')
  rmdirSync(path)
})
await step('modo privacidad: micrófono apagado y cámara bloqueada', async () => {
  await ask('modo privacidad')
  await until(async () => (await page.locator('.indicator', { hasText: 'Micrófono' }).innerText()).includes('Apagado'), 'micrófono encendido')
  check((await ask('activa cámara')).includes('privacidad'), 'la cámara se enciende')
  await ask('modo silencioso')
})
await step('todos los paneles se abren sin errores', async () => {
  await page.click('.menu-button')
  await page.waitForSelector('.menu')
  await page.screenshot({ path: join(shots, 'menu.png') })
  await page.click('.menu-close')
  for (const id of ['ia', 'memoria', 'sistema', 'camara', 'gestos', 'herramientas', 'agentes', 'configuracion']) {
    await page.click('.menu-button')
    await page.click(`.menu button >> nth=${['conversacion', 'ia', 'memoria', 'sistema', 'camara', 'gestos', 'herramientas', 'agentes', 'estado', 'configuracion'].indexOf(id)}`)
    await page.waitForSelector(`[data-panel=${id}]`)
    await page.waitForTimeout(350)
    await page.screenshot({ path: join(shots, `panel-${id}.png`) })
    await page.click(`[data-panel=${id}] .close`)
  }
})
await step('cambiar de motor, con clave cifrada ligada a su servidor', async () => {
  let auth
  const server = createServer((req, res) => {
    auth = req.headers.authorization
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(req.url.endsWith('/models') ? { data: [{ id: 'prueba' }] } : { choices: [{ message: { content: 'Hola desde otro motor.' } }] }))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}/v1`
  await page.evaluate((url) => window.jarvis.call('settings:patch', { ai: { provider: 'custom', baseUrl: { custom: url }, model: { custom: 'prueba' } } }), url)
  const stored = await page.evaluate(() => window.jarvis.call('ai:secret', 'custom', 'clave-secreta').then(() => true, (e) => e.message))
  check((await ask('cuéntame algo')).includes('otro motor'), 'no usa el motor elegido')
  if (stored === true) {
    check(auth === 'Bearer clave-secreta', 'no manda la clave')
    await page.evaluate((url) => window.jarvis.call('settings:patch', { ai: { baseUrl: { custom: url.replace('127.0.0.1', 'localhost') } } }), url)
    await ask('otra cosa').catch(() => {})
    check(auth !== 'Bearer clave-secreta', 'manda la clave a otro servidor')
  } else check(stored.includes('cifrar'), stored)
  server.close()
  await page.evaluate(() => window.jarvis.call('settings:patch', { ai: { provider: 'ollama' } }))
})
await step('la interfaz no puede autorizar programas por su cuenta', async () => {
  const s = await page.evaluate(() => window.jarvis.call('settings:patch', { customApps: [{ name: 'x', path: '/bin/sh' }], agents: { workspace: '/etc' } }))
  check(s.customApps.length === 0 && s.agents.workspace === '', 'se ha colado')
})
await step('todo sigue ahí al reiniciar', async () => {
  await app.close()
  ;({ app, page } = await launch(data, flags))
  check((await page.locator('.mode select').inputValue()) === 'silencioso', 'pierde los ajustes')
  check((await ask('qué recuerdas de color')).includes('verde'), 'pierde la memoria')
})
await step('sin errores en la consola', async () => {
  const real = errors.filter((e) => !/Content Security Policy|example\.com|Failed to load resource/.test(e))
  check(!real.length, real.join('\n'))
})
await app.close()
finish()
