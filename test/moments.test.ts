import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { isGoodMoment, shouldAsk } from '../src/moments.ts'
import { liveIn, makeHome, projectId, removeTemporaryFolders, type Home } from './home.ts'

const MINUTE = 60_000
const now = Date.parse('2026-12-20T12:00:00Z')
const id = projectId('01')
let place: Home
let file: string
beforeEach(() => {
  place = makeHome()
  liveIn(place, vi.stubEnv)
  file = join(place.vibesquad, 'projects', id, 'moments.json')
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(join(place.vibesquad, '.made-by-vibesquad'), '')
})
afterEach(() => void vi.unstubAllEnvs())
afterAll(removeTemporaryFolders)

const never = () => false
const always = () => true

test('asks after a push, or after five turns without one, at most once an hour for a project', async () => {
  for (const [pushed, turns, minutesAgo, asks] of [
    [true, 1, undefined, true], [false, 4, undefined, false], [false, 5, undefined, true], [true, 1, 59, false], [false, 40, 59, false],
    [true, 1, 60, true], [false, 5, 61, true], [false, 4, 600, false], [true, 1, -600, true],
  ] as const) {
    const askedAt = minutesAgo === undefined ? undefined : now - minutesAgo * MINUTE
    expect(shouldAsk({ pushed, turns, askedAt }, now), JSON.stringify({ pushed, turns, minutesAgo })).toBe(asks)
  }

  const turn = (minutes: number, hasPushed: (since: number) => boolean = never) => isGoodMoment({ id, since: now }, hasPushed, now + minutes * MINUTE)
  for (const minutes of [1, 2, 3, 4]) expect(await turn(minutes)).toBe(false)
  expect(await turn(5)).toBe(true)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ turns: 0, askedAt: now + 5 * MINUTE })
  // Turns and pushes within the hour count when it is over.
  for (const minutes of [10, 20, 30, 40, 50, 64]) expect(await turn(minutes, always)).toBe(false)
  expect(await turn(66)).toBe(true)
  const asked = vi.fn(always)
  expect(await turn(200, asked)).toBe(true)
  expect(asked).toHaveBeenCalledWith(now + 66 * MINUTE)
})

test('looks for pushes since the project was set up', async () => {
  const asked = vi.fn(never)
  await isGoodMoment({ id, since: now - 5 }, asked, now)
  expect(asked).toHaveBeenCalledWith(now - 5)
})

test('a project that doesn’t say when it was set up counts from its first turn, also on the next ones', async () => {
  const asked = vi.fn(never)
  for (const minutes of [0, 1, 2]) await isGoodMoment({ id }, asked, now + minutes * MINUTE)
  expect(asked.mock.calls).toEqual([[now], [now], [now]])
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ turns: 3, since: now })
  expect(await isGoodMoment({ id }, always, now + 3 * MINUTE)).toBe(true)
})

test('times that are still to come, from a clock that was wrong, don’t count', async () => {
  const asked = vi.fn(always)
  writeFileSync(file, JSON.stringify({ turns: 0, askedAt: now + 600 * MINUTE }))
  expect(await isGoodMoment({ id, since: now - 5 }, asked, now)).toBe(true)
  expect(asked).toHaveBeenLastCalledWith(now - 5)
  rmSync(file)
  asked.mockReturnValue(false)
  for (const minutes of [0, 1]) await isGoodMoment({ id, since: now + 600 * MINUTE }, asked, now + minutes * MINUTE)
  expect(asked).toHaveBeenLastCalledWith(now)
})

test('when git can’t say if there was a push, the turn still counts', async () => {
  const broken = () => { throw new Error('no') }
  for (const minutes of [1, 2, 3, 4]) expect(await isGoodMoment({ id, since: now }, broken, now + minutes * MINUTE)).toBe(false)
  expect(await isGoodMoment({ id, since: now }, broken, now + 5 * MINUTE)).toBe(true)
})

test('two agents finishing together ask once: the second one waits, and sees that the first one asked', async () => {
  const lock = join(file, '../moments.lock')
  symlinkSync(String(process.pid), lock)
  const second = isGoodMoment({ id, since: now }, always, now + MINUTE)
  await new Promise((resolve) => setTimeout(resolve, 50))
  writeFileSync(file, JSON.stringify({ turns: 0, askedAt: now + MINUTE }))
  rmSync(lock)
  expect(await second).toBe(false)
})

test('a damaged file is as good as none', async () => {
  for (const text of ['', '{', '[]', 'null', '{"turns":"many","askedAt":"soon"}', '{"turns":-1}', `{"turns":1e99,"askedAt":${now + 1e9}}`]) {
    writeFileSync(file, text)
    await isGoodMoment({ id, since: now }, never, now)
    const { turns } = JSON.parse(readFileSync(file, 'utf8'))
    expect(turns, text).toBeLessThanOrEqual(1)
  }
})

test('nothing is written after an uninstall', async () => {
  rmSync(place.vibesquad, { recursive: true })
  await expect(isGoodMoment({ id, since: now }, always, now)).rejects.toThrow()
  expect(existsSync(place.vibesquad)).toBe(false)
})
