import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { KEY_PREFIX } from '@vibesquad/core'
import { checkHomeFolder, homeState, kindOf, listOurs, makeHomeFolder, markHomeFolder } from './folder.ts'
import { log } from './log.ts'
import { apiAddress, places, Problem } from './places.ts'
import { run } from './run.ts'

// Nothing here may log or print what `security` answers: it can be the key.

const SERVICE = 'vibesquad.lol'
const KEY = new RegExp(`^${KEY_PREFIX}[\\w-]{43}$`)
/** What `security` exits with when there is no such key. */
const NOT_THERE = 44

/** `security` is the program that opens the Mac's keychain. Only tests give another one. */
export type KeyOptions = { platform?: NodeJS.Platform; security?: string }
const usesKeychain = ({ platform = process.platform }: KeyOptions) =>
  platform === 'darwin' && process.env.VIBESQUAD_KEY_STORE !== 'file'
const runSecurity = ({ security = '/usr/bin/security' }: KeyOptions, args: string[], input?: string) => run(security, args, { input })

// One key for each API address, so a key from trying things locally never goes to the live site.
const account = () => new URL(apiAddress()).host
const entry = () => ['-s', SERVICE, '-a', account()]
const keyFile = () => join(places.keys(), account().replace(':', '_'))

// Never through a link that someone put there.
const hasKeyFolder = () => homeState() === 'ours' && kindOf(places.keys()) === 'folder'

/** This computer's key, or null when it isn't connected. */
export function readKey(options: KeyOptions = {}): string | null {
  // The file is only there when the keychain refused the newest key, so it comes first.
  return readFile() ?? (usesKeychain(options) ? readKeychain(options) : null)
}

export function saveKey(key: string, options: KeyOptions = {}): void {
  if (!KEY.test(key)) throw new Error('That is not a VibeSquad key.')
  if (usesKeychain(options)) {
    // On standard input, because any program can see another one's arguments. A key has nothing that needs quotes.
    runSecurity(options, ['-i'], `add-generic-password -U ${entry().join(' ')} -w ${key}\n`)
    // `security -i` can fail and still exit 0.
    if (keychainHas(key, options)) {
      if (hasKeyFolder()) rmSync(keyFile(), { force: true })
      return
    }
    log('key', 'The keychain refused the key, so it is in a file.')
  }
  makeHomeFolder()
  markHomeFolder()
  checkHomeFolder()
  const file = keyFile()
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  chmodSync(dirname(file), 0o700)
  rmSync(`${file}.new`, { force: true })
  writeFileSync(`${file}.new`, key, { mode: 0o600 })
  renameSync(`${file}.new`, file)
}

/** Forgets the key for this API address. */
export function deleteKey(options: KeyOptions = {}): void {
  try {
    if (hasKeyFolder()) rmSync(keyFile(), { force: true })
  } finally {
    if (usesKeychain(options)) deleteFromKeychain(entry(), options)
  }
}

/** Forgets every key in the keychain, also the ones from trying things locally. */
export function emptyKeychain(options: KeyOptions = {}): void {
  if (!usesKeychain(options)) return
  for (let tries = 20; tries > 0 && deleteFromKeychain(['-s', SERVICE], options); tries--);
  if (keychainHasAny(options)) throw new Error('There is still a key in the keychain.')
}

/** The same for the keys that are in files. Anything else in that folder is someone else's. */
export function deleteKeyFiles(): void {
  for (const name of listOurs('keys')) rmSync(join(places.keys(), name), { force: true })
}

/** True when there is a key for any address. */
export function hasAnyKey(options: KeyOptions = {}): boolean {
  return listOurs('keys').some((name) => !name.startsWith('.')) || (usesKeychain(options) && keychainHasAny(options))
}

function readFile(): string | null {
  if (!hasKeyFolder()) return null
  try {
    const key = readFileSync(keyFile(), 'utf8').trim()
    return KEY.test(key) ? key : null
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

const noAnswer = () => new Problem("Your Mac's keychain didn't answer. Unlock it, then try again.")

/** Null when there is no such key. */
function findInKeychain(which: string[], options: KeyOptions): string | null {
  const { ok, code, stdout } = runSecurity(options, ['find-generic-password', ...which])
  if (code === NOT_THERE) return null
  if (!ok) throw noAnswer()
  return stdout
}

function readKeychain(options: KeyOptions): string | null {
  const key = findInKeychain([...entry(), '-w'], options)?.trim()
  return key && KEY.test(key) ? key : null
}

const keychainHasAny = (options: KeyOptions) => findInKeychain(['-s', SERVICE], options) !== null

function keychainHas(key: string, options: KeyOptions): boolean {
  try {
    return readKeychain(options) === key
  } catch {
    return false
  }
}

/** True when it deleted one, and false when there was none. */
function deleteFromKeychain(which: string[], options: KeyOptions): boolean {
  const { ok, code } = runSecurity(options, ['delete-generic-password', ...which])
  if (!ok && code !== NOT_THERE) throw noAnswer()
  return ok
}
