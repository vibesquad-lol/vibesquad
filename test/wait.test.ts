import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { isPrintRun } from '../src/print-run.ts'
import { AGENT_OFFERS, AGENT_WAITS, holdWaiting, waitForAntigravity, waitForClaude } from '../src/wait.ts'
import { leaveDraftNews, leaveQuestion, takeNews, wasTold } from '../src/news.ts'
import { allowDrafts, claimOffer, RULE_SETS } from '../src/permissions.ts'
import { claudeHooks, claudeLine, git, liveIn, makeHome, pack, projectId, removeTemporaryFolders, talkToMcp, type Home } from './home.ts'

vi.setConfig({ testTimeout: 60_000 })
const DRAFT = projectId('aa')
const project = { id: projectId('01') }
const POSTED = 'vibesquad: the maker posted the draft you wrote. Say so in one short line, unless you or they already did, and nothing else about vibesquad. ' +
  'If you were in the middle of something, go on with it. New work goes in a new draft.'
let dist: string
let place: Home
let repo: string
let address: string
let status: string
const site = createServer((request, response) => {
  const body = request.url!.endsWith('/me') ? { handle: 'maya', projects: [{ id: projectId('02'), name: 'Recipes', slug: 'recipes', mode: 'ask' }] }
    : { headline: 'Hi', body: '', status, version: 3, audience: 'friends', handEdited: false, media: [] }
  response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body))
})
beforeAll(async () => {
  dist = await pack()
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  address = `http://127.0.0.1:${(site.address() as AddressInfo).port}`
})
beforeEach(() => {
  place = makeHome()
  status = 'draft'
  Object.assign(place.env, { VIBESQUAD_API: address, VIBESQUAD_SITE: 'http://127.0.0.1:8791' })
  liveIn(place, vi.stubEnv)
  repo = join(realpathSync(place.home), 'plants')
  for (const folder of [repo, inProject(), join(place.vibesquad, 'keys'), join(place.vibesquad, 'bin')]) mkdirSync(folder, { recursive: true, mode: 0o700 })
  git('init', '-q', repo)
  git('-C', repo, 'config', 'vibesquad.project', project.id)
  writeFileSync(join(place.vibesquad, '.made-by-vibesquad'), '')
  writeFileSync(join(place.vibesquad, 'keys', new URL(address).host.replace(':', '_')), `vsk_${'a'.repeat(43)}`, { mode: 0o600 })
  writeFileSync(inProject('project.json'), JSON.stringify({ ...project, folders: [repo], name: 'Recipes', site: { api: address, id: projectId('02'), slug: 'recipes' } }))
  save('claude_code')
})
afterEach(() => void vi.unstubAllEnvs())
afterAll(() => {
  site.closeAllConnections()
  site.close()
  removeTemporaryFolders()
})

const inProject = (...names: string[]) => join(place.vibesquad, 'projects', project.id, ...names)
const news = () => join(place.vibesquad, 'news.json')
const save = (agent: string, more: object = {}) => writeFileSync(inProject('sent.json'), JSON.stringify({
  id: DRAFT, day: '2026-12-22', agent, headline: 'Hi', body: '', pictures: [], removed: [], tried: [],
  site: { headline: 'Hi', body: '', api: address, project: projectId('02'), version: 3, audience: 'friends', posted: false, handEdited: false, ready: false, ...more },
}))
const posts = (agent: 'claude_code' | 'antigravity') => leaveDraftNews(project, { id: DRAFT, agent }, 'posted')
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
/** Whether it ends within this time. */
const endsIn = (work: Promise<unknown>, ms: number) => Promise.race([work.then(() => true), pause(ms).then(() => false)])
const claude = (isThere = () => true, limit?: number) => waitForClaude(project, isThere, limit)

test('Claude hears of a post while nobody says anything, once, and the next message has nothing left to say', async () => {
  const waiting = claude()
  expect(await endsIn(waiting, 700)).toBe(false)
  await posts('claude_code')
  expect(await waiting).toBe(true)
  expect(await takeNews(project, 'claude_code', true)).toEqual({})
  expect(existsSync(inProject('wait.json'))).toBe(false)
})

test('only the newest of Claude’s waits goes on, and it ends with nothing when a tool is about to say it', async () => {
  const first = claude()
  const second = claude()
  expect(await first).toBe(false)
  const letGo = holdWaiting(project)
  expect(await second).toBe(false)
  letGo()
  await posts('claude_code')
  expect(await takeNews(project, 'claude_code', true)).toEqual({ draft: 'posted' })
})

test('Claude’s wait ends with nothing at its limit, without Claude, and when there is no open draft', async () => {
  expect(await claude(undefined, 600)).toBe(false)
  let isThere = true
  const waiting = claude(() => isThere)
  isThere = false
  // Whoever comes next still hears it.
  await posts('claude_code')
  expect(await waiting).toBe(false)
  expect(await takeNews(project, 'claude_code', true)).toEqual({ draft: 'posted' })
  save('claude_code', { posted: true })
  expect(await claude()).toBe(false)
  rmSync(inProject('sent.json'))
  await leaveDraftNews(project, { id: DRAFT, agent: 'claude_code' }, 'deleted')
  expect(await claude()).toBe(false)
  expect(await takeNews(project, 'claude_code', true)).toEqual({ draft: 'deleted' })
})

test('the turn that says it never brings a question along, and isn’t counted', async () => {
  await leaveQuestion(project)
  await posts('claude_code')
  expect(await claude()).toBe(true)
  expect(await takeNews(project, 'claude_code', true)).toEqual({})
  expect([await wasTold(project), await wasTold(project)]).toEqual([true, false])
  expect(await takeNews(project, 'claude_code', true)).toMatchObject({ question: expect.any(Number) })
})

test('Antigravity’s wait ends with a post, or in a turn that is going on anyway', async () => {
  save('antigravity')
  const never = new AbortController().signal
  const first = waitForAntigravity(project, never)
  await posts('antigravity')
  expect(await first).toBe('posted')
  // A post that a tool is about to say.
  const letGo = holdWaiting(project)
  const second = waitForAntigravity(project, never)
  await posts('antigravity')
  expect(await endsIn(second, 1200)).toBe(false)
  letGo()
  expect(await second).toBe('posted')
  // One that was deleted waits for the maker's next message, and so does the limit.
  rmSync(inProject('sent.json'))
  await leaveDraftNews(project, { id: DRAFT, agent: 'antigravity' }, 'deleted')
  const third = waitForAntigravity(project, never)
  expect(await endsIn(third, 1200)).toBe(false)
  expect(await takeNews(project, 'antigravity', true)).toEqual({ draft: 'deleted' })
  expect(await third).toBe('over')
  save('antigravity')
  const fourth = waitForAntigravity(project, never, 100)
  expect(await endsIn(fourth, 1200)).toBe(false)
  expect(existsSync(news())).toBe(true)
  await takeNews(project, 'claude_code', true)
  expect(await endsIn(fourth, 1200)).toBe(false)
  expect(await takeNews(project, 'antigravity', true)).toEqual({})
  expect(await fourth).toBe('over')
  await wasTold(project)
  expect(existsSync(news())).toBe(false)
  const stopped = new AbortController()
  const fifth = waitForAntigravity(project, stopped.signal)
  stopped.abort()
  expect(await fifth).toBe('over')
})

const install = async () => {
  expect((await place.cli(dist, ['setup', '--yes'])).code).toBe(0)
  const desk = join(place.vibesquad, 'desk.json')
  if (existsSync(desk)) process.kill(JSON.parse(readFileSync(desk, 'utf8')).pid, 'SIGKILL')
}
const waitLine = () => claudeHooks('PostToolUse').find((hook) => 'asyncRewake' in hook)!

test('the line in Claude’s plugin wakes it with one sentence, and is silent in every other case', async () => {
  const [{ matcher }] = JSON.parse(readFileSync(new URL('../plugin/plugins/vibesquad/hooks/hooks.json', import.meta.url), 'utf8')).hooks.PostToolUse
    .filter(({ hooks }: { hooks: object[] }) => 'asyncRewake' in hooks[0])
  for (const [name, isMeant] of Object.entries({ preview_draft: true, attach_media: true, remove_media: true, submit_draft: true, get_status: false, save_note: false })) {
    expect(new RegExp(`^(${matcher})$`).test(`mcp__plugin_vibesquad_vibesquad__${name}`), name).toBe(isMeant)
  }
  expect(waitLine()).toMatchObject({ asyncRewake: true, timeout: 1860 })
  expect(claudeLine('PostToolUse')).not.toContain('posted')
  const given = { session_id: 'one', cwd: repo, permission_mode: 'default', hook_event_name: 'PostToolUse', tool_name: 'mcp__plugin_vibesquad_vibesquad__preview_draft' }
  const runs = (more: object = {}) => place.run('/bin/sh', ['-c', waitLine().command], { input: JSON.stringify({ ...given, ...more }), extra: { CLAUDE_PROJECT_DIR: repo }, cwd: repo })
  const silence = { code: 0, stdout: '', stderr: '' }
  expect(await runs()).toMatchObject(silence)
  await install()
  // The agent's own program looks at the site, as in a session where nobody types.
  const agent = talkToMcp(place, dist, { cwd: repo, extra: { CLAUDE_PROJECT_DIR: repo, VIBESQUAD_AGENT: 'claude_code' } })
  await agent.open()
  const { result } = await agent.request('tools/list')
  expect(result.tools.map(({ name }: { name: string }) => name)).not.toContain('wait_for_post')
  status = 'posted'
  expect(await runs()).toMatchObject({ code: 2, stdout: '', stderr: `${POSTED}\n` })
  // The end of the turn that said it isn't counted, and the next one is.
  const stop = () => place.run('/bin/sh', ['-c', claudeLine('Stop')], { input: JSON.stringify({ cwd: repo, permission_mode: 'default', hook_event_name: 'Stop', stop_hook_active: false, background_tasks: [] }), extra: { CLAUDE_PROJECT_DIR: repo }, cwd: repo })
  await stop()
  expect(existsSync(inProject('moments.json'))).toBe(false)
  await stop()
  expect(JSON.parse(readFileSync(inProject('moments.json'), 'utf8'))).toMatchObject({ turns: 1 })
  expect(await runs()).toMatchObject(silence)
  await agent.close()
  save('claude_code')
  await posts('claude_code')
  expect(await runs({ agent_id: 'a' })).toMatchObject(silence)
})

test('Claude’s wait ends when Claude is gone, and the post is still there to tell', async () => {
  await install()
  const line = waitLine().command.replaceAll("'", `'\\''`)
  // Claude Code, which starts it and is then closed at once.
  const file = inProject('wait.json')
  writeFileSync(join(place.root, 'input'), JSON.stringify({ cwd: repo, permission_mode: 'default', hook_event_name: 'PostToolUse' }))
  const session = spawn('/bin/sh', ['-c', `/bin/sh -c '${line}' <'${join(place.root, 'input')}' & sleep 3`], { env: { ...place.env, CLAUDE_PROJECT_DIR: repo }, cwd: repo, stdio: 'ignore' })
  await vi.waitFor(() => expect(existsSync(file)).toBe(true), { timeout: 10_000 })
  session.kill('SIGKILL')
  await vi.waitFor(() => expect(existsSync(file)).toBe(false), { timeout: 10_000 })
  await posts('claude_code')
  await pause(1500)
  expect(await takeNews(project, 'claude_code', true)).toEqual({ draft: 'posted' })
})

test('Antigravity’s wait ends for good when no turn comes after its limit, and isn’t renewed', async () => {
  save('antigravity')
  const waiting = waitForAntigravity(project, new AbortController().signal, 100, 1500)
  expect(await endsIn(waiting, 1000)).toBe(false)
  expect(await waiting).toBe('over')
})

test('a run that only prints an answer isn’t asked to wait: it would never end', async () => {
  for (const line of ['agy -p hello', 'agy --print hello', 'agy --prompt=hello', '/x/agy --model a -p', 'agy --input-format stream-json']) expect(isPrintRun(line), line).toBe(true)
  for (const line of ['agy', 'agy -i hello', 'agy --prompt-interactive hello', 'agy --project x', '/opt/a-p/agy --continue']) expect(isPrintRun(line), line).toBe(false)
  save('antigravity')
  await install()
  await allowDrafts(['antigravity'])
  const next = async (...startedBy: string[]) => {
    const agent = talkToMcp(place, dist, { cwd: repo, extra: { VIBESQUAD_AGENT: 'antigravity' }, startedBy })
    await agent.open()
    const { version } = (await agent.tool('get_status', { folder: repo })).draft
    const answer = await agent.tool('preview_draft', { headline: 'Hi', body: '', folder: repo, version })
    await agent.close()
    return answer.next
  }
  expect(await next('agy', '-i', 'hello')).toContain(AGENT_WAITS)
  expect(await next('agy', '-p', 'Secret plans')).not.toContain('wait_for_post')
  expect(place.log()).not.toContain('Secret plans')
})

const agyRules = () => join(place.home, '.gemini/antigravity-cli/settings.json')
const OLD_RULES = RULE_SETS.antigravity.rules.filter((rule) => !rule.includes('wait_for_post'))
const writeRules = (permissions: object) => {
  mkdirSync(join(agyRules(), '..'), { recursive: true })
  writeFileSync(agyRules(), JSON.stringify({ permissions }))
}

test('who allowed drafts before Antigravity could wait is offered it once, with a link to a draft', async () => {
  save('antigravity')
  await install()
  const session = async (...startedBy: string[]) => {
    const agent = talkToMcp(place, dist, { cwd: repo, extra: { VIBESQUAD_AGENT: 'antigravity' }, startedBy: startedBy.length ? startedBy : ['agy'] })
    await agent.open()
    const { version } = (await agent.tool('get_status', { folder: repo })).draft
    return { agent, write: async (): Promise<string> => (await agent.tool('preview_draft', { headline: 'Hi', body: '', folder: repo, version })).next }
  }
  const quiet = async (...startedBy: string[]) => {
    const { agent, write } = await session(...startedBy)
    expect(await write()).not.toMatch(/permission|wait_for_post/)
    await agent.close()
  }
  // Nobody who never allowed drafts, or has rules of their own about it.
  await quiet()
  for (const more of [{ ask: ['mcp(*)'] }, { deny: ['mcp(vibesquad_vibesquad/wait_for_post)'] }]) {
    writeRules({ allow: OLD_RULES, ...more })
    await quiet()
  }
  writeRules({ allow: OLD_RULES.slice(1) })
  await quiet()
  writeRules({ allow: OLD_RULES })
  await quiet('agy', '-p', 'hello')
  // An update is offered by itself.
  const update = join(place.vibesquad, 'update.json')
  writeFileSync(update, JSON.stringify({ checkedAt: Date.now(), latest: '99.0.0' }))
  await quiet()
  writeFileSync(update, JSON.stringify({ checkedAt: Date.now() }))
  expect(existsSync(join(place.vibesquad, 'offered.json'))).toBe(false)

  const { agent, write } = await session()
  expect((await agent.tool('get_status', { folder: repo })).next).not.toContain('permission')
  const [one, two] = [await write(), await write()]
  expect(one).toContain(AGENT_OFFERS('~/.vibesquad/bin/vibesquad drafts allow antigravity'))
  expect(one).toContain('“Want me to tell you right away when your draft is posted? That needs one more permission.”')
  expect(two).not.toContain('permission')
  await agent.close()
  await quiet()
  expect(JSON.parse(readFileSync(agyRules(), 'utf8'))).toEqual({ permissions: { allow: OLD_RULES } })
  // A yes.
  expect((await place.installed(['drafts', 'allow', 'antigravity'])).code).toBe(0)
  const after = await session()
  expect(await after.write()).toContain(AGENT_WAITS)
  await after.agent.close()
})

test('when it can’t be written down that it was offered, it isn’t', async () => {
  save('antigravity')
  await install()
  writeRules({ allow: OLD_RULES })
  mkdirSync(join(place.vibesquad, 'offered.json'))
  expect(claimOffer()).toBe(false)
  rmSync(join(place.vibesquad, 'offered.json'), { recursive: true })
  expect([claimOffer(), claimOffer()]).toEqual([true, false])
})

test('Antigravity gets a tool that waits in the background, and is asked to use it only when that needs no question', async () => {
  save('antigravity')
  await install()
  const { mcpServers: { vibesquad } } = JSON.parse(readFileSync(new URL('../plugin/plugins/vibesquad/mcp_config.json', import.meta.url), 'utf8'))
  expect(vibesquad).toMatchObject({ timeoutSeconds: -1, tools: { wait_for_post: { background: 'always' } } })
  const agent = talkToMcp(place, dist, { cwd: repo, extra: { VIBESQUAD_AGENT: 'antigravity' } })
  await agent.open()
  const { result } = await agent.request('tools/list')
  expect(result.tools.map(({ name }: { name: string }) => name)).toContain('wait_for_post')
  const words = { headline: 'Hi', body: '', folder: repo }
  const { version, next } = await agent.tool('preview_draft', words)
  expect(next).not.toContain('wait_for_post')
  await allowDrafts(['antigravity'])
  expect((await agent.tool('preview_draft', { ...words, version })).next).toContain(AGENT_WAITS)
  expect((await agent.tool('get_status', { folder: repo })).next).not.toContain('wait_for_post')
  const waiting = agent.tool('wait_for_post', { folder: repo })
  // One is enough, also for the words that come after.
  await vi.waitFor(async () => expect((await agent.tool('preview_draft', { ...words, version })).next).not.toContain('wait_for_post'))
  expect(await agent.tool('wait_for_post', { folder: repo })).toMatchObject({ ok: true, state: 'already_waiting' })
  status = 'posted'
  expect(await waiting).toEqual({ ok: true, state: 'posted', next: POSTED })
  // The maker closes Antigravity while it waits.
  status = 'draft'
  save('antigravity')
  void agent.tool('wait_for_post', { folder: repo })
  await vi.waitFor(async () => expect((await agent.tool('wait_for_post', { folder: repo })).state).toBe('already_waiting'))
  expect(await endsIn(agent.close(), 5000)).toBe(true)
})
