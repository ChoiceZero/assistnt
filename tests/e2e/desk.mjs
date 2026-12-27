import { existsSync, rmdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { check, exe, finish, launch, profile, shots, step, talk, until } from './app.mjs'

const data = profile()
const flags = ['--use-fake-device-for-media-stream']
let { page, errors, core, native, close } = await launch(data, flags)
const windows = [errors]
// The fake microphone beeps: keep it out of these checks.
await core.call('settings:patch', { voice: { wakeEnabled: false } })

const { order, ask } = talk(() => page)

await step('la interfaz está aislada', async () => {
  const net = await page.evaluate(() => fetch('https://example.com').then(() => 'pasa', () => 'bloqueado'))
  check(net === 'bloqueado', 'la interfaz puede salir a Internet')
  check((await core.call('shell:exec', 'x').then(() => 'pasa', () => 'rechazado')) === 'rechazado', 'canales de más')
  if (!exe) return
  const extra = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:dialog|open', { options: {} }).then(() => 'pasa', () => 'rechazado'))
  check(extra === 'rechazado', 'la interfaz puede usar más de lo concedido')
})
await step('la cámara está apagada al iniciar', async () => {
  check(await page.locator('.indicator', { hasText: 'Cámara' }).innerText().then((t) => t.includes('Apagada')), 'cámara no apagada')
})
await step('memoria: guardar, duplicar, consultar, olvidar con permiso', async () => {
  check((await ask('recuerda que mi color favorito es el verde')).includes('verde'), 'no guarda')
  await ask('recuerda que mi color favorito es el verde')
  check((await ask('qué recuerdas de color')).split('verde').length === 2, 'recuerdo duplicado')
  await order('olvida color favorito')
  await page.waitForSelector('dialog.confirm button:focus:has-text("No")')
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
if (exe) await step('Windows de verdad: abre una aplicación, la ve, la cierra con permiso y crea una carpeta', async () => {
  check((await ask('abre el bloc de notas')).includes('He abierto'), 'no abre')
  let list
  await until(async () => /notepad/i.test((list = await ask('qué ventanas hay abiertas', 30_000))), () => list, 60_000)
  await order('cierra la ventana notepad')
  await page.click('dialog.confirm button.danger', { timeout: 30_000 })
  await until(async () => (await page.locator('.chat .jarvis').last().innerText()).includes('He cerrado'), 'no la cierra', 30_000)
  const name = `jarvis-e2e-${process.pid}`
  await ask(`crea una carpeta llamada ${name}`)
  const path = [homedir(), process.env.OneDrive].filter(Boolean).map((d) => join(d, 'Desktop', name)).find(existsSync)
  check(path, 'la carpeta no existe')
  rmdirSync(path)
})
await step('modo privacidad: micrófono apagado y cámara bloqueada', async () => {
  await ask('modo privacidad')
  await until(async () => (await page.locator('.indicator', { hasText: 'Micrófono' }).innerText()).includes('Apagado'), 'micrófono encendido')
  check((await ask('activa cámara')).includes('privacidad'), 'la cámara se enciende')
  await ask('modo silencioso')
})
if (native) await step('escritorio y teléfono: cada botón pide lo que dice', async () => {
  const last = () => JSON.stringify(native.acts.at(-1))
  await page.click('.rail button:has-text("Escritorio")')
  await page.click('[data-panel=escritorio] button:text-is("Calculadora")')
  await until(() => last() === '["open_app",{"name":"calculadora"}]', last)
  await page.click('[aria-label="Cerrar Informe: Word"]')
  await until(() => native.acts.some((a) => JSON.stringify(a) === '["window",{"action":"close","title":"#1"}]'), last)
  await page.click('[data-panel=escritorio] .close')
  await page.click('.rail button:has-text("Teléfono")')
  check((await page.locator('[data-panel=telefono]').innerText()).includes('platform-tools'), 'no explica cómo ponerlo')
  await native.setPhone(true)
  await page.click('[data-panel=telefono] button:has-text("Buscar de nuevo")')
  await page.click('[data-panel=telefono] .phone')
  await until(() => native.acts.some(([fn, a]) => fn === 'phone_act' && a.action === 'punto' && /^[01] [01]$/.test(a.target)), last)
  await page.click('[data-panel=telefono] .close')
  check((await ask('mira el móvil')).includes('Enviar'), 'no lee la pantalla')
  check((await page.locator('.chat img').count()) === 1, 'no enseña la pantalla')
})
if (native) await step('ordenador: apagar pide confirmación y se puede cancelar', async () => {
  const last = () => JSON.stringify(native.acts.at(-1))
  await page.click('.rail button:has-text("Escritorio")')
  const p = page.locator('[data-panel=escritorio]')
  await p.locator('button:text-is("Apagar")').click()
  await p.locator('.warning').waitFor()
  check(!native.acts.some(([fn]) => fn === 'power'), 'apaga sin preguntar')
  await p.locator('.warning + .row button:text-is("Apagar")').click()
  await p.locator('text=15 segundos').waitFor()
  await p.locator('button:text-is("Cancelar")').click()
  await until(() => last() === '["power",{"action":"cancelar"}]', last)
  await p.locator('text=sigue como estaba').waitFor()
  await p.locator('.close').click()
  check((await ask('mira la pantalla')).includes('Guardar (botón)'), 'no lee la ventana')
})
if (native) await step('servidor: parado no vuelve solo; se arranca con el botón y se reinicia de viva voz', async () => {
  await ask('abre el panel de estado general')
  await page.click('[data-panel=estado] button:text-is("Parar")')
  await page.locator('.infra:has-text("El servidor está parado")').waitFor()
  await page.waitForTimeout(5500) // it looks every five seconds whether somebody has started it
  check(native.server.stopped, 'ha arrancado solo')
  await page.screenshot({ path: join(shots, 'servidor.png') })
  await page.click('.infra button:text-is("Arrancar")')
  await page.waitForSelector('.infra', { state: 'detached' })
  let connections = 0
  page.on('websocket', (ws) => ws.once('framereceived', () => connections++))
  await order('reinicia el servidor')
  await page.click('dialog.confirm button.danger')
  await until(() => native.server.starts === 2, 'no lo reinicia', 20_000) // it says so aloud first
  await page.waitForSelector('.infra', { state: 'detached' })
  await page.waitForTimeout(2500) // an attempt left over from the fall would connect now, and close this one
  check(connections === 1, `${connections} conexiones tras reiniciar`)
  const back = await ask('qué hora es')
  check(back.includes('Son las'), `no responde al volver: ${back}`)
  await page.click('[data-panel=estado] .close')
  errors.splice(0, errors.length, ...errors.filter((e) => !/WebSocket connection/.test(e))) // it was not there, on purpose
})
if (native) await step('los programas se ven en grande, en el centro, y nunca tapan una pregunta', async () => {
  const { desktop } = native
  const last = () => desktop.docks.at(-1)
  const p = page.locator('[data-panel=ventanas]')
  desktop.opening = { id: '#7', title: 'DuckDuckGo', app: 'msedge' }
  await ask('abre el navegador')
  await until(() => last()?.[0] === '#7' && last()[1], () => JSON.stringify(last()))
  await page.waitForTimeout(500) // the opening animation
  const [x, y, w, h] = last()[1]
  check(w > 1200 && h > 600 && Math.abs(x + w / 2 - (84 + (1440 - 84) / 2)) < 4, `${last()}`)
  const [top, bottom] = [await page.locator('.app > header').boundingBox(), await page.locator('.command').boundingBox()]
  check(y > top.y + top.height && y + h < bottom.y, 'tapa la cabecera o la barra de órdenes')
  await page.screenshot({ path: join(shots, 'ventanas.png') })

  desktop.opening = { id: '#8', title: 'Bandeja de entrada', app: 'outlook' }
  await ask('abre mi correo')
  await until(() => last()[0] === '#8' && last()[1], () => JSON.stringify(last()))
  check((await p.locator('.tabs > span').count()) === 2, 'faltan pestañas')
  await p.locator('.tabs button:text-is("DuckDuckGo")').click()
  await until(() => last()[0] === '#7' && last()[1], () => JSON.stringify(last()))

  await order('todos los días a las 9 di Hola') // needs permission
  await page.waitForSelector('dialog.confirm')
  await until(() => last()[1] === null, 'tapa la pregunta')
  await page.click('dialog.confirm button:has-text("No")')
  await until(() => last()[1], 'no vuelve')

  await p.getByText('Sacar del panel').click()
  await until(() => native.acts.some((a) => JSON.stringify(a) === '["window",{"action":"switch","title":"#7"}]'), 'no la suelta')
  await p.locator('[aria-label="Cerrar Bandeja de entrada"]').click()
  await until(async () => (await p.count()) === 0, 'el panel vacío sigue abierto')
})
await step('rutinas: crear, ejecutar, y crear hablando', async () => {
  await page.click('.rail button:has-text("Rutinas")')
  const p = page.locator('[data-panel=rutinas]')
  await p.getByText('Nueva rutina').click()
  await p.getByLabel('Nombre').fill('Prueba completa')
  await p.getByLabel('Pasos').fill('di Empezamos\nqué hora es')
  await p.getByLabel('Cuándo').selectOption('time')
  await p.locator('input[type=time]').fill('07:30')
  await page.screenshot({ path: join(shots, 'rutina-nueva.png') })
  await p.getByRole('button', { name: 'Guardar' }).click()
  await until(async () => (await p.innerText()).includes('De lunes a viernes a las 07:30'), 'no aparece en la lista')
  await order('prueba completa')
  await until(async () => /Empezamos[\s\S]*Son las/.test(await page.locator('.chat').innerText()), 'no ejecuta los pasos')
  await order('todos los días a las 9 di Hola')
  await page.click('dialog.confirm button.danger')
  await until(async () => (await p.innerText()).includes('Todos los días a las 09:00'), 'no la guarda')
  await page.screenshot({ path: join(shots, 'rutinas.png') })
  await p.locator('.close').click()
})
await step('supervisión: preguntar todo, y aceptar todo tras avisar', async () => {
  await page.click('.indicator:has-text("Permisos")')
  const p = page.locator('[data-panel=supervision]')
  await p.getByText('Preguntar todo').click()
  await until(async () => (await page.locator('.indicator', { hasText: 'Permisos' }).innerText()).includes('Pregunta todo'), 'no cambia')
  await order('qué hora es')
  await page.click('dialog.confirm button:has-text("No")')
  await until(async () => (await page.locator('.chat .jarvis').last().innerText()).includes('Cancelado'), 'no pregunta')
  await p.getByText('Aceptar todo').click()
  check((await page.locator('.indicator', { hasText: 'Permisos' }).innerText()).includes('Pregunta todo'), 'acepta sin avisar')
  await page.screenshot({ path: join(shots, 'supervision.png') })
  await p.locator('button.danger').click()
  await until(async () => (await page.locator('.indicator', { hasText: 'Permisos' }).innerText()).includes('Acepta todo'), 'no cambia')
  check((await ask('cada 45 minutos di Descansa')).includes('Rutina guardada'), 'sigue preguntando')
  await p.getByText('Preguntar solo').click()
  await p.locator('.close').click()
})
await step('todos los ajustes: buscar, cambiar y volver al de fábrica', async () => {
  await page.click('.menu-button')
  await page.click('.menu button:text-is("Todos los ajustes")')
  const p = page.locator('[data-panel=ajustes]')
  await p.getByLabel('Buscar un ajuste').fill('reloj')
  await p.getByLabel('Reloj').click()
  await until(async () => !(await page.locator('.clock').count()), 'no lo aplica')
  await p.getByLabel('Buscar un ajuste').fill('')
  await p.getByLabel('Solo los que has cambiado').check()
  await page.screenshot({ path: join(shots, 'ajustes-cambiados.png') })
  await p.getByLabel('Valor de fábrica: Reloj').click()
  await until(() => page.locator('.clock').count(), 'no vuelve')
  await p.locator('.close').click()
})
await step('cambiar de motor, con clave cifrada ligada a su servidor', async () => {
  const seen = []
  const server = createServer((req, res) => {
    seen.push(req.headers.authorization)
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(req.url.endsWith('/models') ? { data: [{ id: 'prueba' }] } : { choices: [{ message: { content: 'Hola desde otro motor.' } }] }))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${server.address().port}/v1`
  await core.call('settings:patch', { ai: { provider: 'custom', baseUrl: { custom: url }, model: { custom: 'prueba' } } })
  await page.click('.menu-button')
  await page.click('.menu button:text-is("Inteligencia artificial")')
  await page.fill('[data-panel=ia] input[type=password]', 'clave-secreta')
  await page.click('[data-panel=ia] form:has(input[type=password]) button')
  await page.waitForSelector('[data-panel=ia] label:has-text("guardada y cifrada")')
  await page.click('[data-panel=ia] .close')
  check((await ask('cuéntame algo')).includes('otro motor'), 'no usa el motor elegido')
  check(seen.at(-1) === 'Bearer clave-secreta', 'no manda la clave')
  seen.length = 0
  await core.call('settings:patch', { ai: { baseUrl: { custom: url.replace('127.0.0.1', 'localhost') } } })
  await ask('otra cosa')
  check(seen.length && !seen.some(Boolean), 'manda la clave a otro servidor')
  server.close()
  await core.call('settings:patch', { ai: { provider: 'ollama' } })
})
await step('todo sigue ahí al reiniciar', async () => {
  await close()
  const again = await launch(data, flags)
  ;({ page, core, close } = again)
  windows.push(again.errors)
  check((await page.locator('.mode select').inputValue()) === 'silencioso', 'pierde los ajustes')
  check((await ask('qué recuerdas de color')).includes('verde'), 'pierde la memoria')
})
await step('sin errores en la consola', async () => {
  const real = windows.flat().filter((e) => !/Content Security Policy|example\.com|Failed to load resource/.test(e))
  check(!real.length, real.join('\n'))
})
await close()
finish()
