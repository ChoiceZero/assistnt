import { join } from 'node:path'
import { check, finish, launch, profile, shots, step, talk, until } from './app.mjs'

const PANELS = {
  ventanas: 'Ventanas', hilos: 'Hilos', ia: 'Inteligencia artificial', modelos: 'Modelos locales', memoria: 'Memoria', sistema: 'Sistema Windows', camara: 'Cámara', gestos: 'Gestos', herramientas: 'Herramientas', agentes: 'Agentes',
  estado: 'Estado general', escritorio: 'Escritorio', telefono: 'Teléfono', conexiones: 'Conexiones', seguridad: 'Seguridad', rutinas: 'Rutinas', supervision: 'Supervisión', configuracion: 'Configuración', ajustes: 'Todos los ajustes', datos: 'Tus datos', ayuda: 'Ayuda', acerca: 'Acerca de',
}
const { page, errors, core, native, close } = await launch(profile(), ['--use-fake-device-for-media-stream'])
await core.call('settings:patch', { voice: { wakeEnabled: false } })

await step('todos los paneles se abren sin errores', async () => {
  await page.click('.menu-button')
  await page.waitForSelector('.menu')
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(shots, 'menu.png') })
  if (native) {
    await page.setViewportSize({ width: 960, height: 640 })
    await page.screenshot({ path: join(shots, 'menu-minimo.png') })
    await page.setViewportSize({ width: 1440, height: 900 })
  }
  await page.click('.menu-close')
  for (const [id, label] of Object.entries(PANELS)) {
    if (await page.locator(`[data-panel=${id}]`).count()) await page.click(`[data-panel=${id}] .close`)
    await page.click('.menu-button')
    await page.click(`.menu button:text-is("${label}")`)
    await page.waitForSelector(`[data-panel=${id}]`)
    await page.waitForTimeout(350)
    await page.screenshot({ path: join(shots, `panel-${id}.png`) })
    check(!(await page.locator(`[data-panel=${id}] .bad:has-text("ha fallado")`).count()), `${id} falla`)
    await page.click(`[data-panel=${id}] .close`)
  }
  await page.click('.rail button:has-text("Seguridad")')
  await page.click('.rail button:has-text("Inicio")')
  check((await page.locator('.panel').count()) === 0, 'Inicio no despeja la pantalla')
  await page.click('.rail button:has-text("Conversación")')
})
await step('modelos locales: cambiar de voz desde el panel', async () => {
  await page.click('.menu-button')
  await page.click('.menu button:text-is("Modelos locales")')
  const p = page.locator('[data-panel=modelos]')
  await p.getByRole('button', { name: 'Usar: Español de México, Ald' }).click()
  await p.locator('li.chosen', { hasText: 'Ald' }).waitFor()
  check((await core.call('settings:get')).voice.voice === 'es_MX-ald-medium.onnx', 'no cambia el ajuste')
  await p.getByRole('button', { name: 'Usar: Español, Dave' }).click()
  await p.locator('li.chosen', { hasText: 'Dave' }).waitFor()
  await p.getByRole('button', { name: 'Descargar: Catalán, Ona' }).scrollIntoViewIfNeeded()
  // The smallest window: the title of a tall panel stays in reach.
  if (native) await page.setViewportSize({ width: 960, height: 640 })
  await page.screenshot({ path: join(shots, 'modelos-minimo.png') })
  if (native) for (const id of ['conversacion', 'modelos']) { // seen at a slight angle, so give or take a little
    const { x, width } = await page.locator(`[data-panel=${id}]`).boundingBox()
    check(x > 84 - 8 && x + width < 960 + 8, `${id} se sale: de ${x} a ${x + width}`)
  }
  check((await page.locator('.indicator', { hasText: 'Cámara' }).innerText()).includes('Apagada'), 'el estado solo se ve por el color')
  await page.click('[data-panel=modelos] .close')
  if (native) await page.setViewportSize({ width: 1440, height: 900 })
})
await step('hilos: cada conversación por separado, conservar y borrar', async () => {
  const p = page.locator('[data-panel=hilos]')
  const { ask } = talk(() => page)
  await core.call('threads:open', 0)
  await ask('qué hora es')
  await page.click('[data-panel=conversacion] button:text-is("Otras conversaciones")')
  await p.getByRole('button', { name: 'Conversación nueva' }).click()
  await until(async () => !(await page.locator('[data-panel=conversacion] .chat p').count()), 'no empieza de cero')
  await ask('cómo está mi ordenador')
  await p.getByLabel('Conservar: qué hora es').click() // ticked when the core answers
  await p.getByRole('button', { name: 'qué hora es', exact: true }).click()
  await page.locator('[data-panel=conversacion] .chat .user', { hasText: 'qué hora es' }).waitFor()
  check(!(await page.locator('[data-panel=conversacion] .chat').innerText()).includes('ordenador'), 'mezcla las conversaciones')
  await until(async () => (await core.call('threads:list', 'hora')).some((x) => x.kept && x.current), 'no la conserva')
  await page.screenshot({ path: join(shots, 'hilos.png') })
  await p.getByLabel('Borrar: cómo está mi ordenador').click()
  await p.getByRole('button', { name: 'Borrar', exact: true }).click()
  await p.getByLabel('Conservar: cómo está mi ordenador').waitFor({ state: 'detached' })
})
if (native) await step('hilos de T3 Code: leer, contestar, abrir y empezar otro', async () => {
  const p = page.locator('[data-panel=hilos]')
  await p.getByText('Espera tu respuesta').waitFor()
  await p.getByRole('button', { name: 'Pruebas lentas' }).click()
  await p.getByText('¿Las arreglo?').waitFor()
  await p.getByLabel('Mensaje para este hilo').fill('sí')
  await p.getByRole('button', { name: 'Enviar' }).click()
  await p.locator('.chat .user', { hasText: 'sí' }).waitFor()
  await page.screenshot({ path: join(shots, 'hilo-t3.png') })
  await p.getByText('Abrir en T3 Code').click()
  await until(() => native.links.at(-1) === 'https://app.t3.codes/threads/x/mcp:a', () => native.links.join())
  await p.getByRole('button', { name: 'Volver' }).click()
  await p.getByLabel('Tarea para un hilo nuevo').fill('revisa el README')
  await p.getByRole('button', { name: 'Empezar hilo' }).click()
  await p.getByRole('button', { name: 'revisa el README' }).waitFor()
  check(native.acts.some(([fn, a]) => fn === 't3_send' && a.thread === 'mcp:a' && a.message === 'sí'), 'escribe en otro hilo')
})
await step('sin errores en la consola', async () => {
  const real = errors.filter((e) => !/Failed to load resource/.test(e))
  check(!real.length, real.join('\n'))
})
await close()
finish()
