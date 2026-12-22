import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { deleteKey, deleteKeyFiles, emptyKeychain, hasAnyKey, readKey, saveKey, type KeyOptions } from '../src/keys.ts'
import { log } from '../src/log.ts'
import { apiAddress } from '../src/places.ts'
import { liveIn, makeHome, removeTemporaryFolders, type Home } from './home.ts'

const key = `vsk_${'a1-_'.repeat(10)}xyz`
const newKey = `vsk_${'Zz9_'.repeat(10)}abc`
const linux = { platform: 'linux' } as const

vi.mock(import('node:child_process'), async (original) => (await import('./no-real-security.ts')).withoutRealSecurity(await original()))

let place: Home
let mac: KeyOptions
beforeEach(() => {
  place = makeHome()
  mac = { platform: 'darwin', security: place.security }
  liveIn(place, vi.stubEnv)
  vi.stubEnv('VIBESQUAD_KEY_STORE', undefined)
})
afterEach(() => vi.unstubAllEnvs())
afterAll(removeTemporaryFolders)

function ourFolder() {
  mkdirSync(place.vibesquad)
  writeFileSync(join(place.vibesquad, '.made-by-vibesquad'), '')
}

const keyFile = () => join(place.vibesquad, 'keys', '127.0.0.1_9')

test('on a Mac the key is in the keychain, under the address it is for, and not in a file', () => {
  expect(readKey(mac)).toBeNull()
  saveKey(key, mac)
  expect(readKey(mac)).toBe(key)
  expect(place.calls('security').find(({ input }) => input)?.input).toContain('-s vibesquad.lol -a 127.0.0.1:9 ')
  expect(existsSync(place.vibesquad)).toBe(false)
  deleteKey(mac)
  expect(readKey(mac)).toBeNull()
})

test('on Linux the key is in a file only the owner can read, and the keychain is never asked', () => {
  saveKey(key, linux)
  expect(readKey(linux)).toBe(key)
  expect(statSync(keyFile()).mode & 0o777).toBe(0o600)
  expect(statSync(join(keyFile(), '..')).mode & 0o777).toBe(0o700)
  expect(statSync(place.vibesquad).mode & 0o777).toBe(0o700)
  deleteKey(linux)
  expect(readKey(linux)).toBeNull()
  expect(place.calls()).toEqual([])
})

test('saving a key that the keychain silently refused falls back to a file only the owner can read', () => {
  place.set('keychain-refuses')
  saveKey(key, mac)
  expect(readKey(mac)).toBe(key)
  expect(readFileSync(keyFile(), 'utf8')).toBe(key)
  expect(statSync(keyFile()).mode & 0o777).toBe(0o600)
})

test('after the keychain refuses a new key, the old one in it is not used', () => {
  saveKey(key, mac)
  place.set('keychain-refuses')
  saveKey(newKey, mac)
  expect(readKey(mac)).toBe(newKey)
  place.unset('keychain-refuses')
  saveKey(key, mac)
  expect(readKey(mac)).toBe(key)
  expect(existsSync(keyFile())).toBe(false)
})

test('a test that would open the real keychain stops instead', () => {
  expect(() => readKey({ platform: 'darwin' })).toThrow('the real keychain')
})

test('nothing is saved in or deleted from a folder that is not ours', () => {
  mkdirSync(join(place.vibesquad, 'keys'), { recursive: true })
  writeFileSync(keyFile(), key)
  expect(() => saveKey(newKey, linux)).toThrow('something else at')
  expect([readKey(linux), hasAnyKey(linux)]).toEqual([null, false])
  deleteKey(linux)
  deleteKeyFiles()
  log('setup', 'x')
  expect(readFileSync(keyFile(), 'utf8')).toBe(key)
  expect(place.log()).toBe('')
})

test('a key is never read, saved or deleted through a link', () => {
  const outside = join(place.root, 'outside')
  mkdirSync(outside, { mode: 0o755 })
  writeFileSync(join(outside, '127.0.0.1_9'), key)
  ourFolder()
  symlinkSync(outside, join(place.vibesquad, 'keys'))
  expect([readKey(linux), hasAnyKey(linux)]).toEqual([null, false])
  expect(() => saveKey(newKey, linux)).toThrow('keys that vibesquad')
  deleteKey(linux)
  deleteKeyFiles()
  expect(readFileSync(keyFile(), 'utf8')).toBe(key)
  expect(statSync(outside).mode & 0o777).toBe(0o755)
})

test('a locked keychain is not the same as no key', () => {
  saveKey(key, mac)
  place.set('keychain-locked')
  expect(() => readKey(mac)).toThrow('Unlock it')
  expect(() => deleteKey(mac)).toThrow('Unlock it')
})

test('a key is kept for each address, and only this computer can stand in for the live one', () => {
  saveKey(key, mac)
  vi.stubEnv('VIBESQUAD_API', 'http://127.0.0.1:45333')
  expect(readKey(mac)).toBeNull()
  saveKey(newKey, mac)
  vi.stubEnv('VIBESQUAD_API', undefined)
  expect(apiAddress()).toMatch(/^https:\/\//)
  expect(readKey(mac)).toBeNull()
  for (const elsewhere of ['https://example.com', 'http://127.0.0.1.example.com', 'http://localhost:1', 'http://127.0.0.1:80@example.com', 'http://127.0.0.1:1/x']) {
    vi.stubEnv('VIBESQUAD_API', elsewhere)
    expect(() => readKey(mac), elsewhere).toThrow('VIBESQUAD_API')
  }
  vi.stubEnv('VIBESQUAD_API', undefined)
  expect(hasAnyKey(mac)).toBe(true)
  emptyKeychain(mac)
  expect(hasAnyKey(mac)).toBe(false)
  for (const address of ['http://127.0.0.1:9', 'http://127.0.0.1:45333']) {
    vi.stubEnv('VIBESQUAD_API', address)
    expect(readKey(mac)).toBeNull()
  }
})

test('the key never appears in any child process’s arguments or environment, or in the log', () => {
  ourFolder()
  for (const refuses of [false, true]) {
    if (refuses) place.set('keychain-refuses')
    saveKey(key, mac)
    readKey(mac)
    deleteKey(mac)
  }
  for (const { args, env } of place.calls('security')) expect(JSON.stringify({ args, env })).not.toContain(key)
  log('setup', `it said Bearer ${key}, twice: ${key}`)
  expect(place.log()).toContain('it said Bearer vsk_…, twice: vsk_…')
  expect(place.log()).not.toContain(key)
})

test('only a key of ours is saved, so nothing else reaches the keychain’s command line', () => {
  for (const bad of ['', 'vsk_short', `${key}\ndelete-keychain`, `${key} -T /bin/sh`, 'x'.repeat(47)]) {
    expect(() => saveKey(bad, mac)).toThrow('not a vibesquad key')
  }
  expect(place.calls()).toEqual([])
})

test('the log is only for its owner and starts over at 1 MB', () => {
  log('setup', 'nothing is here yet')
  expect(existsSync(place.vibesquad)).toBe(false)
  ourFolder()
  writeFileSync(join(place.vibesquad, 'log'), 'old\n'.repeat(300_000))
  chmodSync(join(place.vibesquad, 'log'), 0o644)
  log('setup', 'two\nlines')
  expect(place.log()).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z setup: two \/ lines\n$/)
  expect(statSync(join(place.vibesquad, 'log')).mode & 0o777).toBe(0o600)
  log('setup', 'more')
  expect(place.log().trim().split('\n')).toHaveLength(2)
})
