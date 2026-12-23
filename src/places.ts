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
function address(name: 'VIBESQUAD_SITE' | 'VIBESQUAD_API' | 'VIBESQUAD_NPM', live: string): string {
  const given = process.env[name]
  if (!given) return live
  if (!/^http:\/\/127\.0\.0\.1(:\d{1,5})?\/?$/.test(given)) {
    throw new Problem(`${name} can only be an address on this computer, like http://127.0.0.1:8790.`)
  }
  return given.replace(/\/$/, '')
}

export const siteAddress = () => address('VIBESQUAD_SITE', LIVE_SITE)
export const apiAddress = () => address('VIBESQUAD_API', liveApi)
/** Where to ask for the newest version. Null for a helper that works with a copy of vibesquad on this computer: npm's isn't for that one. */
export const npmAddress = () => (process.env.VIBESQUAD_API && !process.env.VIBESQUAD_NPM ? null : address('VIBESQUAD_NPM', 'https://registry.npmjs.org'))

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
/** With `@latest`, so that a copy which is on this computer already can't be taken for the newest. */
export const UPDATE_IT = `${GET_IT}@latest`
/**
 * The same for an agent, which runs it from the folder of a project. There npx would believe the project's .npmrc and
 * node_modules, and get or run something else, so it goes to the home folder first. The maker's own npm settings still count.
 * Both say yes for whoever runs it: npx asks before it gets a package, and setup before it adds something.
 */
export const AGENT_GETS_IT = `cd ~ && npx --yes ${UPDATE_IT.slice('npx '.length)} setup --yes`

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
  /** How the maker wants their posts. They can read and change it. */
  voice: () => join(homeFolder(), 'voice.txt'),
  voiceLock: () => join(homeFolder(), 'voice.lock'),
  /** The newest version on npm, and the one the maker was told about. */
  update: () => join(homeFolder(), 'update.json'),
  updateLock: () => join(homeFolder(), 'update.lock'),
  /** Only there once the maker was offered to hear of a post right away. */
  offered: () => join(homeFolder(), 'offered.json'),
  /** What waits for an agent. The hooks' lines in the plugin know this name too. */
  news: () => join(homeFolder(), 'news.json'),
  newsLock: () => join(homeFolder(), 'news.lock'),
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
  // The same numbers: 0.1.1-trial is older than 0.1.1.
  return at >= 0 ? a[at] > b[at] : !one.includes('-') && other.includes('-')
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
