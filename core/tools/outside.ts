import { ImapFlow } from 'imapflow'
import PostalMime from 'postal-mime'
import { locale, t } from '../../shared/i18n'
import { http, ProviderError } from '../ai/providers'

const oneLine = (text: string, max: number) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max)}...` : line
}

/** SearXNG, in the container next to this one, asks the usual search engines without identifying the user. */
export async function searchWeb(server: string, query: string, signal: AbortSignal, { language, results: max } = { language: 'es', results: 6 }): Promise<string> {
  const res = await fetch(`${server}/search?${new URLSearchParams({ q: query, format: 'json', language })}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) })
    .catch((e: Error) => { throw signal.aborted ? e : new Error(t`El buscador no responde. Puede que aún esté arrancando.`) })
  if (!res.ok) throw new Error(t`El buscador ha respondido ${res.status}.`)
  const { results = [], unresponsive_engines: down = [] } = (await res.json()) as { results?: { title: string; url: string; content?: string }[]; unresponsive_engines?: [string, string][] }
  if (!results.length && down.length) throw new Error(t`Los buscadores no responden ahora mismo (${down.map(([name]) => name).join(', ')}). Prueba dentro de un rato.`)
  if (!results.length) return t`No he encontrado nada en Internet sobre «${query}».`
  return `${t`Esto es lo que he encontrado sobre «${query}».`}\n${results.slice(0, max).map((r, i) => `${i + 1}. ${oneLine(r.title, 120)}. ${oneLine(r.content ?? '', 300)}\n${r.url}`).join('\n')}`
}

/** The models each provider recommends for this; the user can write another one. */
export const IMAGE_MODELS = { openai: 'gpt-image-2.6-flare', gemini: 'gemini-2.5-flash-image', xai: 'grok-imagine-image-2.0' }

/** Returns the picture in base64. */
export async function drawImage(provider: keyof typeof IMAGE_MODELS, baseUrl: string, key: string, model: string, prompt: string, signal: AbortSignal): Promise<string> {
  const res = await http(`${baseUrl}/images/generations`, {
    method: 'POST', signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
    // OpenAI's image models always answer in base64 and reject the parameter.
    body: JSON.stringify({ model: model || IMAGE_MODELS[provider], prompt, n: 1, ...(provider === 'openai' ? {} : { response_format: 'b64_json' }) }),
  }, key)
  const image = ((await res.json()) as { data?: { b64_json?: string }[] }).data?.[0]?.b64_json
  if (!image) throw new ProviderError(t`El proveedor no ha devuelto ninguna imagen.`)
  return image
}

export interface Mailbox { server: string; user: string; pass: string; /** Only the tests change these. */ port?: number; tls?: { rejectUnauthorized: boolean } }

const matching = (unread: boolean, about: string) => ({ ...(unread ? { seen: false } : {}), ...(about ? { or: [{ from: about }, { subject: about }] } : {}), ...(!unread && !about ? { all: true } : {}) })

/** Opens the inbox for reading only: nothing is marked, moved or deleted. */
async function inbox<T>({ server, user, pass, port = 993, tls }: Mailbox, work: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = new ImapFlow({ host: server, port, secure: true, auth: { user, pass }, logger: false, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000, ...(tls ? { tls } : {}) })
  client.on('error', () => {}) // also reported by the call in progress
  try {
    await client.connect()
    await client.mailboxOpen('INBOX', { readOnly: true })
    return await work(client)
  } catch (e) {
    const { authenticationFailed, code, message } = e as Error & { authenticationFailed?: boolean; code?: string }
    if (authenticationFailed) throw new Error(t`El servidor de correo no acepta el usuario o la contraseña. Gmail y otros piden una contraseña de aplicación.`)
    throw new Error(t`No puedo leer el correo de ${server}: ${code ?? message}`)
  } finally {
    client.close()
  }
}

/** The number of the last matching message. Numbers only grow, so a higher one later is a new message. */
export const newestMail = (box: Mailbox, about: string): Promise<number> =>
  inbox(box, async (client) => Math.max(0, ...((await client.search(matching(false, about), { uid: true })) || []).slice(-1)))

/** Each tag is read once, also when it never closes: a hostile message must not keep the program busy. */
export const plain = (html: string): string => html.replace(/<(style|script)\b[\s\S]*?(?:<\/\1\s*>|$)|<[^<>]*>/gi, ' ').replace(/&nbsp;/g, ' ')

export function readMail(box: Mailbox, unread: boolean, about = '', count = 5): Promise<string> {
  return inbox(box, async (client) => {
    const uids = (await client.search(matching(unread, about), { uid: true })) || []
    if (!uids.length) return about ? (unread ? t`No hay correos sin leer sobre «${about}».` : t`No hay correos sobre «${about}».`) : unread ? t`No tienes correos sin leer.` : t`La bandeja de entrada está vacía.`
    const found: string[] = []
    for await (const m of client.fetch(uids.slice(-count), { envelope: true, source: { maxLength: 200_000 } }, { uid: true })) {
      const mail = await PostalMime.parse(m.source!)
      const from = m.envelope?.from?.[0]
      const text = mail.text || plain(mail.html ?? '')
      found.unshift(`${from?.name || from?.address || t`Remitente desconocido`}: ${m.envelope?.subject || t`sin asunto`} (${m.envelope?.date?.toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) ?? t`sin fecha`})\n${oneLine(text, 400)}`)
    }
    const n = uids.length
    const total = about
      ? unread ? (n === 1 ? t`Tienes un correo sin leer sobre «${about}».` : t`Tienes ${n} correos sin leer sobre «${about}».`) : n === 1 ? t`Tienes un correo sobre «${about}».` : t`Tienes ${n} correos sobre «${about}».`
      : unread ? (n === 1 ? t`Tienes un correo sin leer.` : t`Tienes ${n} correos sin leer.`) : n === 1 ? t`Tienes un correo.` : t`Tienes ${n} correos.`
    return `${total}${n > found.length ? ` ${t`Estos son los ${found.length} últimos.`}` : ''}\n${found.join('\n\n')}`
  })
}
