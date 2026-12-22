import { readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Something to tell the person, in words they can use. `needs` is what is missing on their computer. */
export class Problem extends Error {
  /** `detail` is what another program said, for the log. */
  constructor(message: string, readonly needs: string[] = [], readonly detail?: string) {
    super(message)
  }
}

const LIVE_SITE = 'https://vibesquad.lol'
export const liveApi = 'https://frbjjawiqggbhxvmubyk.supabase.co'

/** Only this computer can stand in for the live addresses, so nothing can send a key somewhere else. */
function address(name: 'VIBESQUAD_SITE' | 'VIBESQUAD_API', live: string): string {
  const given = process.env[name]
  if (!given) return live
  if (!/^http:\/\/127\.0\.0\.1(:\d{1,5})?\/?$/.test(given)) {
    throw new Problem(`${name} can only be an address on this computer, like http://127.0.0.1:8790.`)
  }
  return given.replace(/\/$/, '')
}

export const siteAddress = () => address('VIBESQUAD_SITE', LIVE_SITE)
export const apiAddress = () => address('VIBESQUAD_API', liveApi)

export function homeFolder(): string {
  const folder = process.env.VIBESQUAD_HOME || join(homedir(), '.vibesquad')
  if (!isAbsolute(folder) || basename(folder) !== '.vibesquad') {
    throw new Problem('VIBESQUAD_HOME has to be a full path that ends in .vibesquad.')
  }
  return folder
}

// A new name here also goes in folder.ts, which knows what uninstall may delete.
/** What anyone can type, in any folder, to set vibesquad up, update it or put it right. */
export const GET_IT = 'npx vibesquad.lol'

export const places = {
  /** Says that vibesquad made this folder. */
  marker: () => join(homeFolder(), '.made-by-vibesquad'),
  launcher: () => join(homeFolder(), 'bin', 'vibesquad'),
  versions: () => join(homeFolder(), 'versions'),
  current: () => join(homeFolder(), 'current'),
  projects: () => join(homeFolder(), 'projects'),
  keys: () => join(homeFolder(), 'keys'),
  log: () => join(homeFolder(), 'log'),
  /** A link to the Node that the launcher remembers. */
  node: () => join(homeFolder(), 'node'),
  lock: () => join(homeFolder(), 'setup.lock'),
  /** Where the desk is, for other runs of this program to find it. */
  desk: () => join(homeFolder(), 'desk.json'),
  deskLock: () => join(homeFolder(), 'desk.lock'),
  /** The rules that were added to Claude Code's settings. */
  allowed: () => join(homeFolder(), 'allowed.json'),
  /** The Connect links that were opened. */
  connect: () => join(homeFolder(), 'connect.json'),
  connectLock: () => join(homeFolder(), 'connect.lock'),
}

/** The folder this program runs from: a packed copy, or one of the installed versions. */
export const here = () => dirname(fileURLToPath(import.meta.url))

export function runsFromInstalledCopy(): boolean {
  try {
    return dirname(realpathSync(here())) === realpathSync(places.versions())
  } catch {
    return false
  }
}

export function versionIn(folder: string): string | null {
  try {
    const { version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
    return typeof version === 'string' ? version : null
  } catch {
    return null
  }
}

export function isNewer(one: string, other: string): boolean {
  const [a, b] = [one, other].map((version) => version.split('.').map((part) => parseInt(part, 10)))
  const at = a.findIndex((part, index) => part !== b[index])
  return at >= 0 && a[at] > b[at]
}

/** What is in a folder, or nothing when it isn't there. */
export function listFolder(folder: string): string[] {
  try {
    return readdirSync(folder).sort()
  } catch {
    return []
  }
}

/** A path the person can read and paste into a terminal. */
export function show(path: string): string {
  const home = homedir()
  const quoted = (text: string) => (/^[\w@%+=:,./-]*$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`)
  return path.startsWith(`${home}/`) ? `~/${quoted(path.slice(home.length + 1))}` : quoted(path)
}
