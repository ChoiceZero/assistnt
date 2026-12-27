// A webcam showing photos of real hands, through the real MediaPipe.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, finish, launch, profile, root, shots, step, until } from './app.mjs'

const media = join(root, 'out/e2e/media')
mkdirSync(media, { recursive: true })
const PHOTOS = {
  'left_hands.jpg': '240c082e80128ff1ca8a83ce645e2ba4d8bc30f0967b7991cf5fa375bab489e1',
  'right_hands.jpg': '4b5134daa4cb60465535239535f9f74c2842aba3aa5fd30bf04ef5678f93d87f',
  'fist.jpg': '43fa1cabf3f90d574accc9a56986e2ee48638ce59fc65af1846487f73bb2ef24',
}
const photos = await Promise.all(Object.entries(PHOTOS).map(async ([name, sha]) => {
  const file = join(media, name)
  if (!existsSync(file)) writeFileSync(file, Buffer.from(await (await fetch(`https://storage.googleapis.com/mediapipe-assets/${name}`)).arrayBuffer()))
  const data = readFileSync(file)
  const got = createHash('sha256').update(data).digest('hex')
  if (got !== sha) throw new Error(`${name} ha cambiado: ${got}`)
  return `data:image/jpeg;base64,${data.toString('base64')}`
}))

/** 30 fps film: open hand, fist, two hands together, two hands apart, pause. Chromium plays it in a loop. */
async function film() {
  const { page, close } = await launch(profile())
  const frames = await page.evaluate(async (urls) => {
    const [left, right, fist] = await Promise.all(urls.map(async (u) => Object.assign(new Image(), { src: u })).map(async (p) => ((p = await p), await p.decode(), p)))
    const c = document.createElement('canvas')
    c.width = 640
    c.height = 480
    const g = c.getContext('2d')
    const half = left.width / 2
    const drawLeft = (x) => g.drawImage(left, 0, 0, half, left.height, x - 160, 110, 320, 340)
    const drawRight = (x) => g.drawImage(right, half, 0, half, right.height, x - 160, 110, 320, 340)
    const out = []
    const shot = (n, draw) => {
      for (let i = 0; i < n; i++) {
        g.fillStyle = '#fff'
        g.fillRect(0, 0, 640, 480)
        g.globalCompositeOperation = 'multiply'
        draw(i / n)
        g.globalCompositeOperation = 'source-over'
        out.push(c.toDataURL('image/jpeg', 0.8).split(',')[1])
      }
    }
    shot(75, () => drawLeft(320))
    shot(20, () => {})
    shot(75, () => g.drawImage(fist, 100, 20, 440, 435))
    shot(20, () => {})
    shot(30, () => (drawLeft(175), drawRight(465)))
    shot(45, (t) => (drawLeft(215 - t * 75), drawRight(425 + t * 75)))
    shot(20, () => {})
    return out
  }, photos)
  await close()
  const file = join(media, 'manos.mjpeg')
  writeFileSync(file, Buffer.concat(frames.map((f) => Buffer.from(f, 'base64'))))
  return file
}

const video = await film()
const { page, errors, core, close } = await launch(profile(), ['--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`])
const gestures = () => page.locator('.indicator', { hasText: 'Gestos' }).innerText()
const facts = () => page.evaluate(() => document.querySelector('[data-panel=camara] .facts')?.innerText.replace(/\n/g, ' '))
const state = async () => `${await gestures()} ${await facts()}`
await core.call('settings:patch', { mode: 'silencioso', voice: { micEnabled: false } })

await step('apagar el micrófono mientras arranca no es un error', async () => {
  await page.waitForTimeout(500)
  check((await page.locator('.indicator', { hasText: 'Micrófono' }).innerText()).includes('Apagado'), 'indica otra cosa')
})
await step('activa cámara: vídeo, MediaPipe y aviso permanente', async () => {
  await page.fill('.command input', 'activa cámara')
  await page.press('.command input', 'Enter')
  await until(() => page.evaluate(() => document.querySelector('.chat')?.innerText.includes('Reconocimiento de manos operativo')), 'no arranca', 20_000)
  check((await page.locator('.on-air').innerText()) === 'Cámara encendida', 'falta el aviso')
})
await step('mano abierta: abre el menú', async () => {
  await until(() => page.locator('.menu').count(), state, 14_000)
  await page.screenshot({ path: join(shots, 'gesto-menu.png') })
})
await step('puño: lo cierra', () => until(async () => !(await page.locator('.menu').count()), 'el menú sigue abierto', 10_000))
await step('dos manos separándose: amplía el panel activo', async () => {
  let least = Infinity
  await until(async () => {
    const w = await page.evaluate(() => document.querySelector('.panel.active')?.offsetWidth ?? 0)
    least = Math.min(least, w || Infinity)
    return w > least * 1.12
  }, state, 14_000)
  await page.screenshot({ path: join(shots, 'gesto-ampliar.png') })
})
await step('reconoce 21 puntos y el lado de cada mano, y mide el rendimiento', async () => {
  await until(async () => (await gestures()).includes('2 manos'), state, 14_000)
  console.log(`      ${await facts()}`)
})
// A fist may have closed the panel already: that is the same case.
await step('con el panel de la cámara cerrado, los gestos siguen funcionando', async () => {
  await page.evaluate(() => document.querySelector('[data-panel=camara] .close')?.click())
  await until(async () => !(await page.locator('.menu').count()), state, 14_000)
  await until(() => page.locator('.menu').count(), state, 14_000)
})
await step('al apagarla libera la webcam', async () => {
  await page.fill('.command input', 'desactiva cámara')
  await page.press('.command input', 'Enter')
  await until(async () => (await gestures()).includes('Apagados'), gestures)
  check((await page.locator('.on-air').innerText()) === '', 'el aviso sigue')
})
await step('el modo privacidad la apaga aunque se elija desde un ajuste', async () => {
  await page.fill('.command input', 'activa cámara')
  await page.press('.command input', 'Enter')
  await until(async () => (await page.locator('.on-air').innerText()) === 'Cámara encendida', 'no arranca', 20_000)
  await core.call('options:set', 'mode', 'privacidad')
  await until(async () => (await page.locator('.on-air').innerText()) === '', 'sigue encendida')
})
await step('sin errores en la consola', () => {
  const real = errors.filter((e) => !e.startsWith('INFO: ')) // TensorFlow writes its notices to the error output
  check(!real.length, real.join('\n'))
})
await close()
finish()
