import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { checkHomeFolder } from '../src/folder.ts'
import { liveIn, makeHome, removeTemporaryFolders, type Home } from './home.ts'

// The lock was let go right after the folder was listed.
vi.mock('../src/places.ts', async (original) => {
  const real = await original<typeof import('../src/places.ts')>()
  return { ...real, listFolder: (folder: string) => [...real.listFolder(folder), 'desk.lock'] }
})

let place: Home
beforeEach(() => {
  place = makeHome()
  liveIn(place, vi.stubEnv)
  mkdirSync(place.vibesquad, { mode: 0o700 })
  writeFileSync(join(place.vibesquad, '.made-by-vibesquad'), '')
})
afterEach(() => void vi.unstubAllEnvs())
afterAll(removeTemporaryFolders)

test('a lock that is let go while the folder is looked at is not in the way', () => {
  expect(checkHomeFolder).not.toThrow()
})

test('something else with the name of a lock is', () => {
  writeFileSync(join(place.vibesquad, 'desk.lock'), '')
  expect(checkHomeFolder).toThrow('desk.lock')
})
