import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { refresh } from '../src/answers.ts'
import { currentDraft, type Draft, postedLately } from '../src/drafts.ts'
import { holding } from '../src/lock.ts'
import { takeNews } from '../src/news.ts'
import type { Project } from '../src/projects.ts'
import { lookAtDrafts } from '../src/watch.ts'
import { liveIn, makeHome, projectId, removeTemporaryFolders, type Home } from './home.ts'

const MINUTE = 60_000
const DRAFT = projectId('aa')
let place: Home
let project: Project
let address: string
let asked: IncomingMessage[]
/** What the stand-in for the site says of the draft. */
let answer: Said
/** And of whose projects this computer can see. */
let account: Said
type Said = { status: number; body: object } | 'broken'
/** The answers wait for these, the first request for the first one. */
let holds: Promise<void>[]
const site = createServer(async (request, response) => {
  asked.push(request)
  await holds.shift()
  const said = request.url!.endsWith('/me') ? account : answer
  if (said === 'broken') request.socket.destroy()
  else response.writeHead(said.status, { 'content-type': 'application/json' }).end(JSON.stringify(said.body))
})
/** Keeps the answer to the next request that has none yet. Returns what lets it go. */
function hold(): () => void {
  let letGo = () => {}
  holds.push(new Promise((resolve) => (letGo = resolve)))
  return letGo
}
const hears = (requests: number) => vi.waitFor(() => expect(asked).toHaveLength(requests), { timeout: 10_000, interval: 10 })
const accountWith = (...ids: string[]) => ({ status: 200, body: { handle: 'maya', projects: ids.map((id) => ({ id, name: 'Recipes', slug: 'recipes', mode: 'ask' })) } })
const words = { headline: 'Shopping lists are here', body: '' }
const draftIs = (status: string, more: object = {}) => ({ status: 200, body: { ...words, status, version: 3, audience: 'friends', handEdited: false, media: [], ...more } })
const gone = { status: 404, body: { error: 'not_found' } }

beforeAll(async () => {
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  address = `http://127.0.0.1:${(site.address() as AddressInfo).port}`
})
beforeEach(() => {
  place = makeHome()
  asked = []
  answer = draftIs('draft')
  account = accountWith(projectId('02'))
  holds = []
  Object.assign(place.env, { VIBESQUAD_API: address, VIBESQUAD_SITE: 'http://127.0.0.1:8791' })
  liveIn(place, vi.stubEnv)
  project = { id: projectId('01'), folders: [place.home], name: 'Recipes', site: { api: address, id: projectId('02'), slug: 'recipes' } }
  mkdirSync(folder(), { recursive: true, mode: 0o700 })
  mkdirSync(join(place.vibesquad, 'keys'), { mode: 0o700 })
  writeFileSync(join(place.vibesquad, '.made-by-vibesquad'), '')
  writeFileSync(key(), `vsk_${'a'.repeat(43)}`, { mode: 0o600 })
  writeFileSync(join(folder(), 'project.json'), JSON.stringify(project))
  save({})
})
afterEach(() => void vi.unstubAllEnvs())
afterAll(() => {
  site.closeAllConnections()
  site.close()
  removeTemporaryFolders()
})

const folder = () => join(place.vibesquad, 'projects', project.id)
const sent = () => join(folder(), 'sent.json')
const key = () => join(place.vibesquad, 'keys', new URL(address).host.replace(':', '_'))
function save(more: object, changedAt = Date.now()): void {
  const draft: Draft = {
    id: DRAFT, day: '2026-12-22', agent: 'antigravity', ...words, pictures: [], removed: [], tried: [],
    site: { ...words, api: address, project: projectId('02'), version: 3, audience: 'friends', posted: false, handEdited: false, ready: false, ...more },
  }
  writeFileSync(sent(), JSON.stringify(draft))
  utimesSync(sent(), new Date(changedAt), new Date(changedAt))
}
const lock = () => join(folder(), 'lock')
/** The lock is a link to nothing, which existsSync says isn't there. */
const isLocked = () => readdirSync(folder()).includes('lock')
const newsLock = () => join(place.vibesquad, 'news.lock')
const news = () => takeNews(project, 'antigravity', true)

test('a draft that was posted from its own link is noticed, without submit_draft, and only once', async () => {
  await lookAtDrafts()
  expect([asked.length, existsSync(join(place.vibesquad, 'news.json'))]).toEqual([1, false])
  expect(asked[0]).toMatchObject({ method: 'GET', url: `/functions/v1/computer/drafts/${DRAFT}` })
  answer = draftIs('posted', { headline: 'Shopping lists!', handEdited: true })
  const later = Date.now() + MINUTE
  await Promise.all([lookAtDrafts(later), lookAtDrafts(later), lookAtDrafts(later)])
  expect(await news()).toEqual({ draft: 'posted' })
  expect(postedLately(project)).toMatchObject([{ headline: 'Shopping lists!' }])
  const before = asked.length
  await lookAtDrafts(later + MINUTE)
  expect([asked.length, await news()]).toEqual([before, {}])
})

test('a draft that was deleted is gone here too, and what goes wrong is never taken for that', async () => {
  let at = Date.now()
  for (const wrong of ['broken', { status: 500, body: {} }, { status: 404, body: {} }, { status: 429, body: { error: 'slow_down' } }, { status: 200, body: [] }] as const) {
    answer = wrong as typeof answer
    await expect(lookAtDrafts(at += MINUTE)).resolves.toBeUndefined()
    expect([currentDraft(project)?.id, await news()], JSON.stringify(wrong)).toEqual([DRAFT, {}])
  }
  answer = gone
  await lookAtDrafts(at += MINUTE)
  expect(await news()).toEqual({ draft: 'deleted' })
  expect(currentDraft(project)).toBeNull()
  expect(place.log()).toBe('')
})

test('the key of a computer that was disconnected stays, so that the next tool can tell the maker', async () => {
  answer = { status: 401, body: { error: 'disconnected' } }
  await lookAtDrafts()
  expect(asked).toHaveLength(1)
  expect(existsSync(key())).toBe(true)
  rmSync(key())
  await lookAtDrafts(Date.now() + MINUTE)
  expect(asked).toHaveLength(1)
})

test('it looks often at first, then less, and not after a day, however many agents are open', async () => {
  const start = Date.now()
  /** How many times it asks from one minute to another, when every agent looks every 20 seconds. */
  const asks = async (from: number, to: number) => {
    asked = []
    for (let at = start + from * MINUTE; at < start + to * MINUTE; at += 20_000) for (let agent = 0; agent < 2; agent++) await lookAtDrafts(at + agent)
    return asked.length
  }
  expect(await asks(0, 5)).toBe(15)
  expect(await asks(30, 40)).toBe(5)
  expect(await asks(180, 240)).toBe(6)
  expect(await asks(24 * 60, 24 * 60 + 30)).toBe(0)
  // The maker wants it changed, so it's new again.
  save({}, start + 25 * 60 * MINUTE)
  expect(await asks(25 * 60, 25 * 60 + 1)).toBe(3)
})

test('nothing is asked about a draft that is only here, that was posted, or without a project', async () => {
  save({ posted: true })
  await lookAtDrafts()
  rmSync(sent())
  writeFileSync(join(folder(), 'draft.json'), JSON.stringify({ id: DRAFT, day: '2026-12-22', ...words, pictures: [], removed: [], tried: [] }))
  await lookAtDrafts()
  rmSync(place.vibesquad, { recursive: true })
  await lookAtDrafts()
  expect([asked.length, existsSync(place.vibesquad)]).toEqual([0, false])
})

test('looking doesn’t change the draft here, and doesn’t hold a tool up', async () => {
  const before = [readFileSync(sent(), 'utf8'), statSync(sent()).mtimeMs]
  answer = draftIs('draft', { headline: 'The maker is writing' })
  const letGo = hold()
  const looking = lookAtDrafts()
  await hears(1)
  // A tool can take its turn while the site is slow.
  expect(await holding(lock(), () => 'mine', 0)).toBe('mine')
  letGo()
  await looking
  expect([readFileSync(sent(), 'utf8'), statSync(sent()).mtimeMs]).toEqual(before)
  expect(isLocked()).toBe(false)
})

test('an agent whose own tool says that it was posted isn’t told again', async () => {
  answer = draftIs('posted')
  await lookAtDrafts()
  await refresh(project, currentDraft(project)!)
  expect(await news()).toEqual({})
})

test('a draft that another account can’t see isn’t called deleted, and stays here', async () => {
  answer = gone
  let at = Date.now()
  for (const now of [accountWith(projectId('03')), accountWith(), { status: 500, body: {} }, { status: 200, body: {} }, 'broken'] as const) {
    account = now as Said
    await lookAtDrafts(at += MINUTE)
    expect([asked.at(-1)!.url, currentDraft(project)?.id, await news()], JSON.stringify(now)).toEqual(['/functions/v1/computer/me', DRAFT, {}])
  }
  // The first account is back, and there it was deleted.
  account = accountWith(projectId('03'), projectId('02'))
  await lookAtDrafts(at += MINUTE)
  expect([currentDraft(project), await news()]).toEqual([null, { draft: 'deleted' }])
})

test.each([['posted', draftIs('posted')], ['deleted', gone]])('when what waits for the agent is in use, the next look still tells it: %s', async (what, said) => {
  answer = said
  symlinkSync(`${process.pid}.other`, newsLock())
  await lookAtDrafts()
  expect(currentDraft(project)?.site?.posted).toBe(false)
  rmSync(newsLock())
  await lookAtDrafts(Date.now() + MINUTE)
  expect(await news()).toEqual({ draft: what })
})

test('two looks at the same moment tell it once', async () => {
  answer = draftIs('posted')
  const [first, second] = [hold(), hold()]
  const one = lookAtDrafts()
  await hears(1)
  // As when both read it before either wrote it.
  rmSync(join(folder(), 'looked.json'))
  const other = lookAtDrafts()
  await hears(2)
  first()
  await one
  expect(await news()).toEqual({ draft: 'posted' })
  second()
  await other
  expect(await news()).toEqual({})
})

test.each([['posted', draftIs('posted')], ['deleted', gone]])('when a tool finds it first while a look waits for the site, the agent isn’t told twice: %s', async (_what, said) => {
  answer = said
  const letGo = hold()
  const looking = lookAtDrafts()
  await hears(1)
  // What submit_draft does.
  await holding(lock(), () => refresh(project, currentDraft(project)!))
  letGo()
  await looking
  expect(await news()).toEqual({})
})

test('a program that ends during a look loses nothing: the next look tells it', { timeout: 30_000 }, async () => {
  answer = draftIs('posted')
  const program = join(place.root, 'looks.mjs')
  await build({
    stdin: { contents: `import { lookAtDrafts } from './watch.ts'; await lookAtDrafts()`, resolveDir: join(import.meta.dirname, '../src') },
    outfile: program, bundle: true, platform: 'node', format: 'esm', external: ['sharp'], logLevel: 'error',
  })
  const start = () => spawn(process.execPath, [program],
    { env: { ...process.env, ...place.env }, stdio: ['ignore', 'ignore', 'inherit'] })
  // While the site is slow.
  const letGo = hold()
  const one = start()
  await hears(1)
  one.kill('SIGKILL')
  await once(one, 'exit')
  letGo()
  expect([currentDraft(project)?.site?.posted, isLocked()]).toEqual([false, false])
  // While it saves what it found.
  rmSync(join(folder(), 'looked.json'))
  symlinkSync(`${process.pid}.other`, newsLock())
  const two = start()
  await vi.waitFor(() => expect(isLocked()).toBe(true), { timeout: 10_000, interval: 10 })
  // Long enough to be past the lock, and not long enough for it to give up.
  await new Promise((resolve) => setTimeout(resolve, 300))
  two.kill('SIGKILL')
  await once(two, 'exit')
  rmSync(newsLock())
  await lookAtDrafts(Date.now() + MINUTE)
  expect(await news()).toEqual({ draft: 'posted' })
  expect(isLocked()).toBe(false)
})
