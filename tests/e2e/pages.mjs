import { join } from 'node:path'
import { check, finish, launch, profile, shots, step, talk, until } from './app.mjs'

const { page, errors, core, native, close } = await launch(profile(), ['--use-fake-device-for-media-stream'])
await core.call('settings:patch', { voice: { wakeEnabled: false }, mode: 'silencioso' })
const { ask } = talk(() => page)

await step('otro idioma: lo cambia todo, también lo que responde', async () => {
  await core.call('settings:patch', { ui: { language: 'en' } })
  await page.waitForSelector('.rail button:has-text("Desktop")')
  check((await ask('qué hora es')).startsWith('It is '), 'responde en español')
  await page.click('.rail button:has-text("Desktop")')
  await page.click('[data-panel=escritorio] button:text-is("Calculator")')
  await until(async () => /I have opened|not in the list/.test(await page.locator('.chat').innerText()) || native, 'no traduce lo nativo')
  await page.screenshot({ path: join(shots, 'ingles.png') })
  await page.click('[data-panel=escritorio] .close')
  await core.call('settings:patch', { ui: { language: 'es' } })
  await page.waitForSelector('.rail button:has-text("Escritorio")')
})
await step('tema claro y color propio', async () => {
  const at = () => page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('.app')).getPropertyValue('--c')].join())
  const dark = await at()
  await core.call('settings:patch', { ui: { look: 'claro' } })
  await page.waitForSelector('html.light', { state: 'attached' })
  await page.click('.rail button:has-text("Ajustes")')
  await page.click('.rail button:has-text("Seguridad")')
  await page.waitForTimeout(4500) // an error on screen has its own colour
  await page.screenshot({ path: join(shots, 'claro.png') })
  await page.locator('[data-panel=configuracion] input[type=color]').fill('#cc2288')
  await until(async () => (await at()).endsWith('204 34 136'), at)
  await page.waitForTimeout(2500) // the hologram changes slowly
  await page.screenshot({ path: join(shots, 'claro-propio.png') })
  await core.call('settings:patch', { ui: { look: 'oscuro', theme: 'electrico' } })
  await until(async () => (await at()) === dark, at)
  await page.click('[data-panel=seguridad] .close')
  await page.click('[data-panel=configuracion] .close')
})
if (native) await step('acerca de: versión, enlaces e informe de un fallo', async () => {
  await ask('abre el panel acerca de')
  const p = page.locator('[data-panel=acerca]')
  await p.getByText('Código fuente').click()
  await until(() => native.links.at(-1) === 'https://github.com/ChoiceZero/assistnt', () => native.links.join())
  await p.getByText('Informar de un fallo').click()
  await until(() => /issues\/new\?labels=bug&body=.*JARVIS\+\d.*Windows\+11/.test(native.links.at(-1)), () => native.links.join())
  await page.screenshot({ path: join(shots, 'acerca.png') })
  await p.locator('.close').click()
})
await step('sin errores en la consola', async () => {
  const real = errors.filter((e) => !/Failed to load resource/.test(e))
  check(!real.length, real.join('\n'))
})
await close()
finish()
