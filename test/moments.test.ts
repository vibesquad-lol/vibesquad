import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { askAfterPush, countTurn, noteAsked, shouldAsk } from '../src/moments.ts'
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

test('it’s time half an hour after the last question when there was a push, and an hour after it for five turns alone', async () => {
  for (const [pushed, turns, minutesAgo, asks] of [
    [true, 1, undefined, true], [false, 4, undefined, false], [false, 5, undefined, true], [true, 1, 29, false], [true, 1, 30, true],
    [true, 40, 29, false], [false, 40, 59, false], [false, 5, 60, true], [false, 4, 600, false], [true, 1, -600, true],
  ] as const) {
    const askedAt = minutesAgo === undefined ? undefined : now - minutesAgo * MINUTE
    expect(shouldAsk({ pushed, turns, askedAt }, now), JSON.stringify({ pushed, turns, minutesAgo })).toBe(asks)
  }

  const turn = (minutes: number, hasPushed: (since: number) => boolean = never) => countTurn({ id, since: now }, hasPushed, now + minutes * MINUTE)
  for (const minutes of [1, 2, 3, 4]) expect(await turn(minutes)).toBe(false)
  // It stays the moment until the question was handed over.
  for (const minutes of [5, 6]) expect(await turn(minutes)).toBe(true)
  expect(await noteAsked({ id }, now + 6 * MINUTE, now + 7 * MINUTE)).toBe(true)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ turns: 0, askedAt: now + 7 * MINUTE })
  for (const minutes of [10, 20, 30, 36]) expect(await turn(minutes, always)).toBe(false)
  const asked = vi.fn(always)
  expect(await turn(37, asked)).toBe(true)
  expect(asked).toHaveBeenCalledWith(now + 7 * MINUTE)
  expect(await turn(66)).toBe(false)
  expect(await turn(67)).toBe(true)
})

test('a push in the middle of a turn asks at once, and only once, also for two agents together', async () => {
  const push = (minutes: number, hasPushed = always) => askAfterPush({ id, since: now }, hasPushed, now + minutes * MINUTE)
  expect(await push(1, never)).toBe(false)
  expect((await Promise.all([push(2), push(2), push(2)])).filter(Boolean)).toHaveLength(1)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ turns: 0, askedAt: now + 2 * MINUTE })
  expect([await push(31), await push(32)]).toEqual([false, true])
  // One that was left waiting before that is an old one.
  expect(await noteAsked({ id }, now + 20 * MINUTE, now + 33 * MINUTE)).toBe(false)
  expect(JSON.parse(readFileSync(file, 'utf8')).askedAt).toBe(now + 32 * MINUTE)
})

test('the file from 0.1.1 is read as it is, so an update never asks again early', async () => {
  writeFileSync(file, JSON.stringify({ turns: 6, askedAt: now - 20 * MINUTE }))
  expect(await countTurn({ id, since: now - 600 * MINUTE }, always, now)).toBe(false)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ turns: 7, askedAt: now - 20 * MINUTE })
})

test('looks for pushes since the project was set up', async () => {
  const asked = vi.fn(never)
  await countTurn({ id, since: now - 5 }, asked, now)
  expect(asked).toHaveBeenCalledWith(now - 5)
})

test('a project that doesn’t say when it was set up counts from its first turn, also on the next ones', async () => {
  const asked = vi.fn(never)
  for (const minutes of [0, 1, 2]) await countTurn({ id }, asked, now + minutes * MINUTE)
  expect(asked.mock.calls).toEqual([[now], [now], [now]])
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ turns: 3, since: now })
  expect(await countTurn({ id }, always, now + 3 * MINUTE)).toBe(true)
})

test('times that are still to come, from a clock that was wrong, don’t count', async () => {
  const asked = vi.fn(always)
  writeFileSync(file, JSON.stringify({ turns: 0, askedAt: now + 600 * MINUTE }))
  expect(await countTurn({ id, since: now - 5 }, asked, now)).toBe(true)
  expect(asked).toHaveBeenLastCalledWith(now - 5)
  rmSync(file)
  asked.mockReturnValue(false)
  for (const minutes of [0, 1]) await countTurn({ id, since: now + 600 * MINUTE }, asked, now + minutes * MINUTE)
  expect(asked).toHaveBeenLastCalledWith(now)
})

test('when git can’t say if there was a push, the turn still counts', async () => {
  const broken = () => { throw new Error('no') }
  for (const minutes of [1, 2, 3, 4]) expect(await countTurn({ id, since: now }, broken, now + minutes * MINUTE)).toBe(false)
  expect(await countTurn({ id, since: now }, broken, now + 5 * MINUTE)).toBe(true)
})

test('a damaged file is as good as none', async () => {
  for (const text of ['', '{', '[]', 'null', '{"turns":"many","askedAt":"soon"}', '{"turns":-1}', `{"turns":1e99,"askedAt":${now + 1e9}}`]) {
    writeFileSync(file, text)
    await countTurn({ id, since: now }, never, now)
    const { turns } = JSON.parse(readFileSync(file, 'utf8'))
    expect(turns, text).toBeLessThanOrEqual(1)
  }
})

test('nothing is written after an uninstall', async () => {
  rmSync(place.vibesquad, { recursive: true })
  await expect(countTurn({ id, since: now }, always, now)).rejects.toThrow()
  expect(existsSync(place.vibesquad)).toBe(false)
})
