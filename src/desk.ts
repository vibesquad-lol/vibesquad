import { spawn } from 'node:child_process'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { request as ask } from 'node:http'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Draft } from './drafts.ts'
import { readJson } from './files.ts'
import { homeState } from './folder.ts'
import { holding } from './lock.ts'
import { log } from './log.ts'
import { apiAddress, here, isNewer, places, siteAddress, versionIn } from './places.ts'
import { deskEnvironment, run } from './run.ts'
import { refusal } from './words.ts'

// The desk is a small web server on this computer, in desk-server.ts. This is how the rest of the helper finds it, starts it
// and stops it. Any program can take the desk's port once it is gone, so the two prove to each other that they have read the
// same secret, and never say it.

export type Desk = { port: number; pid: number; version: string; secret: string; name: string; api: string; site: string }

export const readDesk = (): Desk | null => {
  const desk = readJson<Desk>(places.desk())
  const isWhole = desk && Number.isInteger(desk.port) && Number.isInteger(desk.pid) && desk.pid > 1 &&
    /^[\w-]{43}$/.test(desk.secret) && /^[0-9a-f-]{36}$/.test(desk.name) && typeof desk.version === 'string'
  return isWhole ? desk : null
}

/** Only someone with the secret can make this, and it doesn't give the secret away. */
export const prove = (secret: string, ...about: (string | number)[]) =>
  createHmac('sha256', secret).update(JSON.stringify(about)).digest('base64url')

/** A desk that starts with a new secret also has new addresses, so nobody who heard the old ones can use them. */
export const previewToken = ({ secret }: Pick<Desk, 'secret'>, { id }: Pick<Draft, 'id'>) => prove(secret, 'preview', id)
export const previewAddress = (desk: Desk, draft: Draft) => `http://127.0.0.1:${desk.port}/d/${previewToken(desk, draft)}/`

/** Says something to the desk. False when nothing answers, or something that isn't our desk. */
export function tellDesk({ port, secret }: Desk, what: 'hello' | 'stop' | 'send'): Promise<boolean> {
  // New each time, and the desk takes each only once.
  const once = randomBytes(32).toString('base64url')
  return new Promise((resolve) => {
    const request = ask({
      host: '127.0.0.1', port, method: 'POST', path: '/desk', agent: false, signal: AbortSignal.timeout(3000),
      headers: { 'content-type': 'application/json' },
    }, (response) => {
      let text = ''
      response.setEncoding('utf8').on('data', (part) => {
        text += part
        if (text.length > 1000) response.destroy()
      })
      response.on('close', () => resolve(text === JSON.stringify({ proof: prove(secret, 'answer', port, what, once) })))
    })
    request.on('error', () => resolve(false))
    request.end(JSON.stringify({ do: what, once, proof: prove(secret, 'ask', port, what, once) }))
  })
}

export const myVersion = () => versionIn(here()) ?? '0.0.0'
const isFor = ({ version, api, site }: Desk) => !isNewer(myVersion(), version) && api === apiAddress() && site === siteAddress()

/** The desk, started when there is none. One from before an update is asked to make place. */
export async function ensureDesk(): Promise<Desk> {
  const running = readDesk()
  if (running && isFor(running) && await tellDesk(running, 'hello')) return running
  return holding(places.deskLock(), async () => {
    const desk = readDesk()
    let follows = false
    if (desk && await tellDesk(desk, isFor(desk) ? 'hello' : 'stop')) {
      if (isFor(desk)) return desk
      follows = await hasEnded(desk.pid)
    }
    const name = randomUUID()
    // Not in the folder of a project: that can be moved or thrown away.
    spawn(process.execPath, [join(here(), 'cli.mjs'), 'desk', name, ...(follows ? [FOLLOWS] : [])], {
      cwd: '/', detached: true, stdio: 'ignore', env: deskEnvironment(),
    }).on('error', (error) => log('desk', error.message)).unref()
    for (let tries = 0; tries < 300; tries++) {
      await sleep(50)
      const started = readDesk()
      if (started?.name === name) return started
    }
    throw refusal('no_desk')
  })
}

/** Said to a desk that takes the place of one that was ours until a moment ago. */
export const FOLLOWS = 'follows'

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

async function hasEnded(pid: number): Promise<boolean> {
  for (let tries = 0; tries < 200 && isRunning(pid); tries++) await sleep(50)
  return !isRunning(pid)
}

/** For uninstall. Returns a line for the person when it can't tell whether the desk still runs. */
export async function stopDesk(): Promise<string[]> {
  const desk = homeState() === 'ours' ? readDesk() : null
  if (!desk || (await tellDesk(desk, 'stop') && await hasEnded(desk.pid)) || !isRunning(desk.pid)) return []
  // It doesn't answer. The number can be another program's by now, so only its own name makes it ours to stop.
  const { ok, stdout } = run('ps', ['-ww', '-o', 'args=', '-p', String(desk.pid)], { timeout: 5000 })
  if (!ok && isRunning(desk.pid)) {
    return [`Maybe a small vibesquad program that doesn't answer, as process ${desk.pid}. It couldn't be checked, so it was left alone. ` +
      'It stops when this computer restarts.']
  }
  if (!stdout.includes(` desk ${desk.name}`)) return []
  process.kill(desk.pid, 'SIGKILL')
  if (!(await hasEnded(desk.pid))) throw new Error(`The desk, process ${desk.pid}, did not stop.`)
  return []
}
