import { join } from 'node:path'
import { check, finish, launch, profile, shots, step } from './app.mjs'

const PANELS = {
  ia: 'Inteligencia artificial', memoria: 'Memoria', sistema: 'Sistema Windows', camara: 'Cámara', gestos: 'Gestos', herramientas: 'Herramientas', agentes: 'Agentes',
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
await step('sin errores en la consola', async () => {
  const real = errors.filter((e) => !/Failed to load resource/.test(e))
  check(!real.length, real.join('\n'))
})
await close()
finish()
