import { accessSync, chmodSync, constants, lstatSync, mkdirSync, readdirSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homeFolder, listFolder, places, Problem, show, versionIn } from './places.ts'

// What in ~/.vibesquad is vibesquad's. Nothing is deleted, replaced or changed in a folder without the marker file, and
// with it only the names below are.

type Kind = 'file' | 'folder' | 'link' | 'nothing' | 'something else'

/** What is at a path, without following a link. */
export function kindOf(path: string): Kind {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return 'nothing'
  return stat.isSymbolicLink() ? 'link' : stat.isDirectory() ? 'folder' : stat.isFile() ? 'file' : 'something else'
}

const MARKER = '.made-by-vibesquad'
const LOCKS = /^(setup|desk|connect|voice|update|news)\.lock(\.\d+)?$/
/** The Mac's Finder leaves these in folders that someone looked at. */
const FINDER = '.DS_Store'
const VERSION = /^\d+\.\d+\.\d+(-[\w.-]+)?(\.(new|old))?$/

export const PROJECT = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** A key file is named after the address its key is for. keys.ts makes them, and only for these addresses. */
const KEY_FILE = /^(127\.0\.0\.1(_\d{1,5})?|[a-z0-9]+\.supabase\.co)(\.new)?$/

/** The folders where only some names are vibesquad's. */
const SHARED = ['bin', 'versions', 'projects', 'keys'] as const
type Shared = (typeof SHARED)[number]
const isShared = (name: string): name is Shared => (SHARED as readonly string[]).includes(name)

/** The kind of thing vibesquad makes under this name, in the folder itself or in one of the folders in it. */
function kindWeMake(name: string, inside: '' | Shared = ''): Kind | undefined {
  if (name === FINDER) return 'file'
  if (inside === 'projects') return PROJECT.test(name) ? 'folder' : undefined
  if (inside === 'bin') return /^vibesquad(\.new)?$/.test(name) ? 'file' : undefined
  if (inside === 'versions') return VERSION.test(name) ? 'folder' : undefined
  if (inside === 'keys') return KEY_FILE.test(name) ? 'file' : undefined
  if (name === MARKER || name === 'log' || /^((desk|connect|allowed|update|news)\.json|voice\.txt)(\.new)?$/.test(name)) return 'file'
  if (isShared(name)) return 'folder'
  return /^(current|node)(\.new)?$|^node\.\d+$/.test(name) || LOCKS.test(name) ? 'link' : undefined
}

/**
 * What vibesquad made in one of its folders. Nothing when that folder is a link: what it goes to is someone else's, whatever
 * the names in it are. Use this, and not `listFolder`, for anything that is deleted or believed.
 */
export function listOurs(inside: Shared): string[] {
  const folder = join(homeFolder(), inside)
  if (homeState() !== 'ours' || kindOf(folder) !== 'folder') return []
  return listFolder(folder).filter((name) => kindOf(join(folder, name)) === kindWeMake(name, inside))
}

/** `theirs` is all that vibesquad didn't make. `inTheWay` is the part of it with a name that vibesquad needs. */
function sort(home: string) {
  const theirs: string[] = []
  const inTheWay: string[] = []
  const look = (inside: '' | Shared) => {
    for (const name of listFolder(join(home, inside))) {
      const path = join(inside, name)
      const kind = kindWeMake(name, inside)
      const there = kindOf(join(home, path))
      // Gone since the folder was listed: another run of the helper let go of its lock, or finished a file.
      if (there === 'nothing') continue
      if (kind !== there) (kind ? inTheWay : theirs).push(path)
      else if (!inside && isShared(name)) look(name)
    }
  }
  look('')
  return { theirs: [...theirs, ...inTheWay].sort(), inTheWay }
}

/** `empty` is also a folder with no more than a lock in it. */
export type HomeState = 'missing' | 'empty' | 'ours' | 'not ours'
export function homeState(home = homeFolder()): HomeState {
  if (kindOf(home) === 'nothing') return 'missing'
  try {
    const names = readdirSync(home)
    if (kindOf(join(home, MARKER)) === 'file') return 'ours'
    return names.every((name) => name === FINDER || LOCKS.test(name)) ? 'empty' : 'not ours'
  } catch {
    // A file, a link to nothing, or a folder that can't be looked into.
    return 'not ours'
  }
}

/** The version that is set up, or null. */
export const installedVersion = () => (homeState() === 'ours' ? versionIn(places.current()) : null)

function refuseTheirs(): void {
  const home = homeFolder()
  if (homeState(home) !== 'not ours') return
  throw new Problem(`There is already something else at ${show(home)}, so vibesquad left it alone. Move it, then run this again.`)
}

/** Stops when something that isn't vibesquad's is where it would go. */
export function checkHomeFolder(): void {
  refuseTheirs()
  const home = homeFolder()
  const [first] = homeState(home) === 'ours' ? sort(home).inTheWay : []
  if (first) {
    throw new Problem(`There is something at ${show(join(home, first))} that vibesquad didn't put there. Move it, then run this again.`)
  }
}

/** Makes the folder when it isn't there. Returns true when it did. */
export function makeHomeFolder(): boolean {
  refuseTheirs()
  return mkdirSync(homeFolder(), { recursive: true, mode: 0o700 }) !== undefined
}

/** Marks the folder as vibesquad's. Returns false when it already was. */
export function markHomeFolder(): boolean {
  refuseTheirs()
  const home = homeFolder()
  if (homeState(home) === 'ours') return false
  if (statSync(home).mode & 0o077) chmodSync(home, 0o700)
  writeFileSync(places.marker(), "vibesquad made this folder. Please don't put your own things in it.\n", { mode: 0o600 })
  return true
}

const launcherCommand = () => `${show(places.launcher())} uninstall`

/**
 * Deletes what vibesquad made, and leaves the lock and the folder. Returns a line for each thing that is still there. The
 * launcher and one copy of the program go last, so this can be run again when it is stopped.
 */
export function emptyHomeFolder(): string[] {
  const home = homeFolder()
  if (homeState(home) !== 'ours') return []
  try {
    accessSync(home, constants.W_OK)
  } catch {
    return [`${show(home)}, because it can't be written to. To finish, run: chmod u+w ${show(home)} && ${launcherCommand()}`]
  }
  const left: string[] = []
  const remove = (name: string, inside: '' | Shared = '') => {
    const whole = join(home, inside, name)
    const kind = kindOf(whole)
    // Our own links are deleted, never followed. Anything of another kind than we make is someone else's.
    if (kind === 'nothing' || kind !== kindWeMake(name, inside)) return
    if (!inside && isShared(name)) for (const one of listOurs(name)) remove(one, name)
    try {
      if (inside === 'versions' && kind === 'folder') {
        for (const one of listFolder(whole)) if (one !== 'cli.mjs') rmSync(join(whole, one), { recursive: true, force: true })
        rmSync(join(whole, 'cli.mjs'), { force: true })
        rmdirSync(whole)
      } else if (!inside && isShared(name)) {
        if (!listFolder(whole).length) rmdirSync(whole)
      } else rmSync(whole, { recursive: true, force: true })
    } catch {
      left.push(`${show(whole)}, because it couldn't be deleted. To finish, run: chmod -R u+w ${show(whole)} && ${launcherCommand()}`)
    }
  }
  const last = ['current', 'versions', 'node', 'bin', MARKER]
  for (const name of listFolder(home)) if (!last.includes(name) && !LOCKS.test(name)) remove(name)
  if (!left.length) {
    remove('current')
    remove('versions')
  }
  if (!left.length) {
    remove('node')
    remove('bin')
  }
  const { theirs } = sort(home)
  if (theirs.length) left.push(`${show(home)}, because it has things in it that aren't vibesquad's: ${theirs.map(show).join(', ')}`)
  // Without its marker the folder is theirs.
  if (left.length === (theirs.length ? 1 : 0)) remove(MARKER)
  return left
}

/** Removes the folder when nothing is left in it. Someone who made it a link themselves keeps the link. */
export function removeHomeFolder(): void {
  const home = homeFolder()
  if (kindOf(home) !== 'folder' || homeState(home) !== 'empty') return
  try {
    rmdirSync(home)
  } catch {
    // Another setup has started in it.
  }
}
