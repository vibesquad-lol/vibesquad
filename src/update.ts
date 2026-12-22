import http from 'node:http'
import https from 'node:https'
import { readJson, writeJson } from './files.ts'
import { homeState, installedVersion } from './folder.ts'
import { holding } from './lock.ts'
import { isNewer, npmAddress, places } from './places.ts'

// Whether there is a newer vibesquad on npm. The tools ask, in the background, while an agent is open. Everything else, also
// the hook, only reads what they wrote down. Nothing here updates anything.

const DAY = 24 * 60 * 60_000
const LONGEST_REPLY = 100_000
/** Nothing else from npm's answer is ever used, and an agent gets to read this. */
const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/

/** `told` is the newest version that an agent was asked to tell the maker about. */
type Known = { checkedAt?: number; latest?: string; told?: string }

function read(): Known {
  const { checkedAt, latest, told } = readJson<Record<string, unknown>>(places.update()) ?? {}
  const isVersion = (value: unknown): value is string => typeof value === 'string' && VERSION.test(value)
  return { ...(typeof checkedAt === 'number' && { checkedAt }), ...(isVersion(latest) && { latest }), ...(isVersion(told) && { told }) }
}
const save = (more: Known) => writeJson(places.update(), { ...read(), ...more })

/** Asks npm for the newest version, at most once a day for this computer. Nobody hears it when that doesn't work. */
export async function lookForUpdate(now = Date.now()): Promise<void> {
  try {
    const address = npmAddress()
    // A time that is still to come is from a clock that was wrong.
    const isTime = ({ checkedAt } = read()) => checkedAt === undefined || checkedAt > now || now - checkedAt >= DAY
    if (!address || homeState() !== 'ours' || !isTime()) return
    // Written down before asking, so that another session doesn't ask too, and one that fails waits a day as well.
    const isMine = await holding(places.updateLock(), () => {
      if (!isTime()) return false
      save({ checkedAt: now })
      return true
    }, 2000)
    const latest = isMine && await newestOn(address)
    if (latest) await holding(places.updateLock(), () => save({ latest }), 2000)
  } catch {
    // Tomorrow is another chance.
  }
}

/** Sends no more than the question itself. Redirects are not followed. */
function newestOn(address: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    (address.startsWith('http:') ? http : https).get(`${address}/vibesquad.lol/latest`, { signal: AbortSignal.timeout(5000), rejectUnauthorized: true }, (response) => {
      let text = ''
      response.setEncoding('utf8').on('data', (part) => {
        text += part
        if (text.length > LONGEST_REPLY) response.destroy(new Error('The answer was too long.'))
      })
      response.on('error', reject)
      response.on('end', () => {
        try {
          const version: unknown = JSON.parse(text)?.version
          resolve(response.statusCode === 200 && typeof version === 'string' && VERSION.test(version) ? version : null)
        } catch (error) {
          reject(error)
        }
      })
    }).on('error', reject)
  })
}

/** The version that is out, when it's newer than the one that is set up now. */
export function newerVersion(): string | null {
  const { latest } = read()
  const mine = installedVersion()
  return latest && mine && isNewer(latest, mine) ? latest : null
}

/** The new version to tell the maker about, for the first one who asks. Everyone after that gets nothing, in any project. */
export async function tellOnce(): Promise<{ latest: string; mine: string } | null> {
  const toTell = () => {
    const latest = newerVersion()
    const { told } = read()
    return latest && (!told || isNewer(latest, told)) ? latest : null
  }
  try {
    if (!toTell()) return null
    return await holding(places.updateLock(), () => {
      const [latest, mine] = [toTell(), installedVersion()]
      if (!latest || !mine) return null
      save({ told: latest })
      return { latest, mine }
    }, 500)
  } catch {
    return null
  }
}
