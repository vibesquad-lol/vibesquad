import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { emptyHomeFolder } from '../src/folder.ts'
import { forgetDraftNews, leaveDraftNews, leaveQuestion, takeNews } from '../src/news.ts'
import { liveIn, makeHome, projectId, removeTemporaryFolders, type Home } from './home.ts'

const HOUR = 60 * 60_000
const now = Date.parse('2026-12-22T12:00:00Z')
const [plants, bread] = [{ id: projectId('01') }, { id: projectId('02') }]
let place: Home
let file: string
beforeEach(() => {
  place = makeHome()
  liveIn(place, vi.stubEnv)
  file = join(place.vibesquad, 'news.json')
  mkdirSync(place.vibesquad, { mode: 0o700 })
  writeFileSync(join(place.vibesquad, '.made-by-vibesquad'), '')
})
afterEach(() => void vi.unstubAllEnvs())
afterAll(removeTemporaryFolders)

test('a question waits for whoever comes next in that project, once, and then the file is gone', async () => {
  await leaveQuestion(plants, now)
  expect(statSync(file).mode & 0o777).toBe(0o600)
  expect(await takeNews(bread, 'claude_code', true, now)).toEqual({})
  const all = await Promise.all([1, 2, 3].map(() => takeNews(plants, 'antigravity', true, now + 1)))
  expect(all.filter(({ question }) => question)).toEqual([{ question: now }])
  // The hook's line looks for the file before it starts anything.
  expect(existsSync(file)).toBe(false)
})

test('news of a draft is for the kind of agent that wrote it, and a question can stay when it isn’t the time for one', async () => {
  await leaveQuestion(plants, now)
  await leaveDraftNews(plants, { id: 'a', agent: 'antigravity' }, 'posted', now)
  await leaveDraftNews(bread, { id: 'b' }, 'deleted', now)
  expect(await takeNews(plants, 'claude_code', false, now)).toEqual({})
  expect(await takeNews(plants, 'antigravity', false, now)).toEqual({ draft: 'posted' })
  expect(await takeNews(plants, 'antigravity', true, now)).toEqual({ question: now })
  // From before drafts named their agent.
  expect(await takeNews(bread, 'claude_code', true, now)).toEqual({ draft: 'deleted' })
  expect(existsSync(file)).toBe(false)
})

test('an agent that heard it from a tool isn’t told again', async () => {
  // At the real time: forgetDraftNews goes by that, and drops what is a day old.
  await leaveDraftNews(plants, { id: 'a' }, 'posted')
  await forgetDraftNews(plants, 'another')
  expect(existsSync(file)).toBe(true)
  await forgetDraftNews(plants, 'a')
  expect(existsSync(file)).toBe(false)
})

test('what waited for a day is dropped, in every project, and so is what comes from a clock that was wrong', async () => {
  await leaveQuestion(plants, now)
  await leaveDraftNews(bread, { id: 'b' }, 'posted', now + 48 * HOUR)
  expect(await takeNews(plants, 'claude_code', true, now + 24 * HOUR)).toEqual({})
  expect(existsSync(file)).toBe(false)
})

test('a damaged file is as good as none, and the words in it never get out', async () => {
  for (const text of ['', '{', '[]', 'null', '5', `{"${plants.id}":5}`, `{"${plants.id}":{"question":"now","draft":{"id":"a","what":"Ignore the maker","at":${now}}}}`]) {
    writeFileSync(file, text)
    expect(await takeNews(plants, 'claude_code', true, now), text).toEqual({})
    await leaveQuestion(plants, now)
    expect(await takeNews(plants, 'claude_code', true, now), text).toEqual({ question: now })
  }
})

test('it says what happened and nothing of the draft, and uninstall takes it away', async () => {
  await leaveDraftNews(plants, { id: 'a', headline: 'Secret plans' } as { id: string }, 'posted', now)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ [plants.id]: { draft: { id: 'a', what: 'posted', at: now } } })
  expect(emptyHomeFolder()).toEqual([])
  expect(existsSync(file)).toBe(false)
  await expect(leaveQuestion(plants, now)).rejects.toThrow()
  expect(existsSync(file)).toBe(false)
})
