import http from 'node:http'
import https from 'node:https'
import { computerRoutes, type ConnectReply, type ErrorReply } from '@vibesquad/core'
import { deleteKey, type KeyOptions, readKey, saveKey } from './keys.ts'
import { apiAddress, here, versionIn } from './places.ts'
import { isWord, refusal, wordOf } from './words.ts'

// The only code that reads the key, and all it does with it is send it to apiAddress().

type Request = { headers?: http.OutgoingHttpHeaders; body?: string | Uint8Array; timeout?: number }
/** `data` is null when the answer wasn't JSON, as from a proxy or the sign-in page of a café. */
type Reply = { status: number; data: Partial<ErrorReply> | null }

const LONGEST_REPLY = 1024 * 1024

/** Read once: an update can take this copy away while it runs. */
const VERSION = versionIn(here()) ?? 'unknown'
/** The site said so, and it will say the same until the maker updates and this program starts again. */
let isTooOld = false

/** Always to the one address. Redirects are not followed, so nothing goes anywhere else. */
function send(method: string, path: string, { headers, body, timeout = 20_000 }: Request = {}): Promise<Reply> {
  const address = apiAddress()
  const onThisComputer = address.startsWith('http:')
  return new Promise((resolve, reject) => {
    const request = (onThisComputer ? http : https).request(address + path, {
      method,
      headers: { 'x-vibesquad-helper': VERSION, ...headers, ...(body === undefined ? {} : { 'content-length': Buffer.byteLength(body) }) },
      signal: AbortSignal.timeout(timeout),
      // An agent of its own has no proxy. The shared one can have, from the person's settings, and the live site needs that.
      agent: onThisComputer ? new http.Agent() : undefined,
      // NODE_TLS_REJECT_UNAUTHORIZED=0 would give the key to anyone in between.
      rejectUnauthorized: true,
    }, (response) => {
      const parts: Buffer[] = []
      let length = 0
      response.on('data', (part: Buffer) => {
        length += part.length
        if (length > LONGEST_REPLY) response.destroy(new Error('The answer was too long.'))
        else parts.push(part)
      })
      response.on('error', reject)
      response.on('end', () => {
        let data: unknown = null
        try {
          data = JSON.parse(Buffer.concat(parts).toString('utf8'))
        } catch {
          // Not from our function.
        }
        resolve({ status: response.statusCode ?? 0, data: typeof data === 'object' ? data : null })
      })
    })
    request.on('error', reject)
    request.end(body)
  })
}

async function ask<T>(method: string, route: string, body: object | undefined, { key, timeout }: { key?: string; timeout?: number } = {}): Promise<T> {
  if (isTooOld) throw refusal('helper_too_old')
  let reply: Reply
  try {
    reply = await send(method, `/functions/v1/computer${route}`, {
      headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
      timeout,
    })
  } catch {
    throw refusal('offline')
  }
  const { status, data } = reply
  if (status === 200 && data) return data as T
  if (!data && status < 500) throw refusal('offline')
  const { error, ...more } = data ?? {}
  if (status === 426 || error === 'helper_too_old') {
    isTooOld = true
    throw refusal('helper_too_old')
  }
  throw isWord(error) ? refusal(error, more) : refusal(status < 500 && error ? 'not_understood' : 'try_later')
}

export const isConnected = (options?: KeyOptions) => readKey(options) !== null

export type AskOptions = { timeout?: number; quietly?: boolean }
/**
 * Asks vibesquad's `computer` function for something as this computer. `quietly` is for when nobody hears what went
 * wrong: then the key of a computer that was disconnected stays, so that the next one who asks is told.
 */
export async function askSite<T>(method: string, route: string, body?: object, { timeout, quietly = false }: AskOptions = {}): Promise<T> {
  const key = readKey()
  if (!key) throw refusal('not_connected')
  try {
    return await ask<T>(method, route, body, { key, timeout })
  } catch (error) {
    // Someone can have connected it again while this ran.
    if (wordOf(error) === 'disconnected' && !quietly && readKey() === key) deleteKey()
    throw error
  }
}

/** Turns a code from the Connect page into this computer's key, and saves that. Returns whose account it is. */
export async function connect(code: string, verifier: string): Promise<string> {
  const { key, maker } = await ask<ConnectReply>('POST', computerRoutes.connect, { code, verifier })
  saveKey(key)
  return maker.handle
}

/** Throws when vibesquad can't be reached, or won't talk to this helper. Says nothing about who is asking. */
export async function checkReachable(): Promise<void> {
  await ask('GET', computerRoutes.me, undefined).catch((error) => {
    if (['offline', 'helper_too_old'].includes(wordOf(error)!)) throw error
  })
}

/** Takes this computer off the account. Fails when it may still be on it. */
export async function disconnect(options: KeyOptions): Promise<void> {
  const key = readKey(options)
  if (!key) return
  const { status } = await send('DELETE', `/functions/v1/computer${computerRoutes.me}`, {
    headers: { authorization: `Bearer ${key}` }, timeout: 10_000,
  })
  // 401: someone disconnected it in Settings already.
  if (status !== 200 && status !== 401) throw new Error(`Disconnecting this computer: the answer was ${status}.`)
}

/** Sends a picture to the one-time address the site gave for it, on our own server whatever that address says. */
export async function upload(uploadUrl: string, bytes: Uint8Array, type: string): Promise<void> {
  const { pathname, search } = new URL(uploadUrl)
  if (!pathname.startsWith('/storage/v1/object/upload/sign/')) throw refusal('unsure')
  try {
    // What it answers doesn't matter: the picture can be there from an earlier try, and finishing it looks for itself.
    await send('PUT', pathname + search, { headers: { 'content-type': type }, body: bytes, timeout: 120_000 })
  } catch {
    throw refusal('offline')
  }
}
