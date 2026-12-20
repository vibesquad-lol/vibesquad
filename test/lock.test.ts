import { spawn } from 'node:child_process'
import { lutimesSync, mkdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { holding } from '../src/lock.ts'
import { liveIn, makeHome, removeTemporaryFolders, type Home } from './home.ts'

let place: Home
let lock: string
beforeEach(() => {
  place = makeHome()
  liveIn(place, vi.stubEnv)
  mkdirSync(place.vibesquad, { mode: 0o700 })
  writeFileSync(join(place.vibesquad, '.made-by-vibesquad'), '')
  lock = join(place.vibesquad, 'desk.lock')
})
afterEach(() => void vi.unstubAllEnvs())
afterAll(removeTemporaryFolders)

test('work that lost its lock leaves the lock of the one who has it now', async () => {
  await holding(lock, () => {
    rmSync(lock)
    symlinkSync('1', lock)
  })
  expect(readlinkSync(lock)).toBe('1')
})

test('work that lost its lock to other work in the same process leaves that one alone', async () => {
  let letGo = () => {}
  let other!: Promise<void>
  await holding(lock, () => {
    rmSync(lock)
    other = holding(lock, () => new Promise<void>((resolve) => { letGo = resolve }))
  })
  expect(readlinkSync(lock).split('.')[0]).toBe(String(process.pid))
  letGo()
  await other
  expect(() => readlinkSync(lock)).toThrow('ENOENT')
})

test('a lock whose process number went to another program is taken over, and one that is held is not', async () => {
  const other = spawn('/bin/sleep', ['60'])
  try {
    symlinkSync(String(other.pid), lock)
    await expect(holding(lock, () => 'mine', 300)).rejects.toMatchObject({ word: 'busy' })
    // From before that program was started.
    const before = Date.now() / 1000 - 600
    lutimesSync(lock, before, before)
    expect(await holding(lock, () => 'mine', 5000)).toBe('mine')
  } finally {
    other.kill()
  }
})
