// A real conversation with the local Ollama. Skipped, and reported as skipped, where there is none.
import { check, finish, launch, profile, step, until } from './app.mjs'

const { page, core, close } = await launch(profile(), ['--use-fake-device-for-media-stream'])
await core.call('settings:patch', { mode: 'silencioso', voice: { micEnabled: false } })
const ai = await core.call('ai:status')
const ask = async (text) => {
  const count = () => page.locator('.chat .jarvis').count()
  const before = await count()
  await page.fill('.command input', text)
  await page.press('.command input', 'Enter')
  await until(async () => (await count()) > before, `sin respuesta a «${text}»`, 60_000)
  const reply = await page.locator('.chat .jarvis').last().innerText()
  console.log(`      ${text}\n      -> ${reply}`)
  return reply
}
if (!ai.modelReady) console.log(`--    IA real: omitida (${ai.detail})`)
else {
  await step(`${ai.model} conversa en español`, async () => check(/jarvis|j\.a\.r/i.test(await ask('Hola, ¿quién eres? Responde en una frase.')), 'no sabe quién es'))
  await step('elige la herramienta adecuada', async () => {
    await ask('Tengo que comprar pan mañana, apúntamelo como tarea pendiente')
    const tasks = await core.call('memory:list', 'pan')
    check(tasks.some((t) => t.category === 'tarea'), 'no ha usado task_add')
  })
}
await close()
finish()
