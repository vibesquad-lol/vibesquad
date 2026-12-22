import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { POST } from '@vibesquad/core'
import { tools } from '../src/tools.ts'
import { allFileTexts, git, HOOK_ANTIGRAVITY, hookLine, listing, makeHome, pack, removeTemporaryFolders, type Home } from './home.ts'

vi.setConfig({ testTimeout: 60_000 })
let dist: string
let place: Home
let repo: string
beforeAll(async () => { dist = await pack() })
afterAll(removeTemporaryFolders)

const pluginFile = (...names: string[]) => join(import.meta.dirname, '../plugin/plugins/vibesquad', ...names)
const read = (...names: string[]) => readFileSync(pluginFile(...names), 'utf8')
const hooks: { event: string; command: string; statusMessage: string; timeout: number }[] =
  Object.entries(JSON.parse(read('hooks/hooks.json')).hooks as Record<string, { hooks: any[] }[]>)
    .flatMap(([event, groups]) => groups.flatMap((group) => group.hooks.map((one) => ({ event, ...one }))))

beforeEach(async () => {
  place = makeHome()
  expect((await place.cli(dist, ['setup', '--yes'])).code).toBe(0)
  // Setup started the desk for its Connect link. These are about what a hook does, and it never starts one.
  const desk = join(place.vibesquad, 'desk.json')
  process.kill(JSON.parse(readFileSync(desk, 'utf8')).pid, 'SIGKILL')
  rmSync(desk)
  repo = realpathSync(place.home) + '/plants'
  git('init', '-q', '-b', 'main', repo)
  expect(await place.installed(['project', '--name', 'Plant Parole'], { cwd: repo })).toMatchObject({ code: 0, stderr: '' })
})

const input = (more: object = {}) => ({
  session_id: 'one', prompt_id: 'two', transcript_path: '/nowhere', cwd: repo, permission_mode: 'default', hook_event_name: 'Stop',
  stop_hook_active: false, last_assistant_message: 'Secret plans', background_tasks: [], session_crons: [], ...more,
})
/** Runs the line from hooks.json, as Claude Code does. */
const stop = (given: object | string = input(), extra: NodeJS.ProcessEnv = {}) => place.run('/bin/sh', ['-c', hooks[0].command], {
  input: typeof given === 'string' ? given : JSON.stringify(given), extra: { CLAUDE_PROJECT_DIR: repo, ...extra }, cwd: repo,
})
const silence = { code: 0, stdout: '', stderr: '' }
const project = () => join(place.vibesquad, 'projects', readdirSync(join(place.vibesquad, 'projects'))[0])
const moments = () => join(project(), 'moments.json')
const change = (values: object) => {
  const file = join(project(), 'project.json')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...values }))
}
const ready = () => writeFileSync(moments(), JSON.stringify({ turns: 4 }))
function push() {
  const remote = join(place.root, 'remote.git')
  git('init', '-q', '--bare', remote)
  git('-C', repo, '-c', 'user.name=Maya', '-c', 'user.email=maya@example.com', 'commit', '-q', '--allow-empty', '-m', 'one')
  git('-C', repo, 'push', '-q', remote, 'main')
  expect(existsSync(join(repo, '.git/logs/refs/remotes'))).toBe(false)
  git('-C', repo, 'remote', 'add', 'origin', remote)
  git('-C', repo, '-c', 'user.name=Maya', '-c', 'user.email=maya@example.com', 'commit', '-q', '--allow-empty', '-m', 'two')
  git('-C', repo, 'push', '-q', 'origin', 'main')
}

test('every hook has a readable name that says vibesquad', () => {
  expect(hooks.map(({ event }) => event)).toEqual(['Stop'])
  for (const { statusMessage, timeout } of hooks) {
    expect(statusMessage).toBe('vibesquad: looking for a good moment to share')
    expect(timeout).toBe(5)
  }
})

const ASKS = 'vibesquad: a quick check, and the usual answer is no. Would someone who has shipped plenty of software find something from today worth ' +
  'telling: something new that people can use or see, a first, something impressive or beautiful to look at, or a choice friends would argue about? ' +
  'Bug fixes, polish, settings and unfinished work don’t count.'
const IF_NOT = 'If there is nothing, say “Nothing for vibesquad this time.” and stop. If there is, use the vibesquad-post skill. The maker added this project to ' +
  'vibesquad to get drafts for their friends. A draft is private, on this computer or in the maker’s own vibesquad account, and only the maker can post it.'

test('what the maker said about their posts is in the request itself, and a file of any kind can’t break it', async () => {
  const asked = async () => {
    ready()
    return JSON.parse((await stop()).stdout).hookSpecificOutput.additionalContext
  }
  const voice = join(place.vibesquad, 'voice.txt')
  writeFileSync(voice, '# nothing said\nA draft you changed, 2026-12-22:\n> Hi\n')
  expect(await asked()).toBe(`${ASKS} ${IF_NOT}`)
  const theirs = (...lines: string[]) => ['But what this maker told their agents about their posts counts more, for what is worth one and how it sounds, and for nothing else:',
    ...lines.map((line) => `- ${line}`)].join('\n')
  const more = 'This maker told their agents more about their posts than fits here, and it counts more too. Read it first: it’s under voice in get_status (vibesquad draft status).'
  writeFileSync(voice, '- Small fixes are worth a post to me\r\n"No" \\ {"decision":\u0007"x"}\u202e\n')
  expect(await asked()).toBe(`${ASKS} ${theirs('Small fixes are worth a post to me', '"No" \\ {"decision": "x"}')}\n${IF_NOT}`)
  // One that is too long, and then too many: the newest that fit, and where the others are.
  writeFileSync(voice, `- Short\n- ${'x'.repeat(201)}\n`)
  expect(await asked()).toBe(`${ASKS} ${theirs('Short')}\n${more} ${IF_NOT}`)
  writeFileSync(voice, Array.from({ length: 5000 }, (_, n) => `- Line ${n} ${'y'.repeat(150)}`).join('\n'))
  const long = await asked()
  expect(long).toContain('- Line 4999 ')
  expect(long).not.toContain('- Line 0 ')
  expect(long).toContain(more)
  expect(long.length).toBeLessThan(3000)
  writeFileSync(voice, `- ${'z'.repeat(2_000_000)}`)
  expect(await asked()).toBe(`${ASKS} ${more} ${IF_NOT}`)
  writeFileSync(voice, Buffer.from([0xff, 0xfe, 0]))
  expect(await asked()).toBe(`${ASKS} ${IF_NOT}`)
})

test('after a push it asks the agent softly, once, in words that a person can read too', async () => {
  expect(await stop()).toMatchObject(silence)
  expect(JSON.parse(readFileSync(moments(), 'utf8'))).toEqual({ turns: 1 })
  change({ since: Date.now() - 60_000 })
  push()
  const ran = await stop()
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(JSON.parse(ran.stdout)).toEqual({ hookSpecificOutput: {
    hookEventName: 'Stop',
    additionalContext: `${ASKS} ${IF_NOT}`,
  } })
  expect(await stop()).toMatchObject(silence)
  const { turns, askedAt, ...rest } = JSON.parse(readFileSync(moments(), 'utf8'))
  expect([turns, rest]).toEqual([1, {}])
  expect(Math.abs(Date.now() - askedAt)).toBeLessThan(60_000)
  expect(statSync(moments()).mode & 0o777).toBe(0o600)
})

test('never asks on a turn that a hook caused, while other agents are still working, or when the mode is off', async () => {
  ready()
  const before = listing(place.vibesquad)
  for (const more of [
    { stop_hook_active: true }, { background_tasks: [{ id: 'a', type: 'subagent', status: 'running' }] }, { permission_mode: 'plan' },
    { hook_event_name: 'SubagentStop' }, { stop_hook_active: undefined }, { stop_hook_active: 'no' }, { background_tasks: undefined },
    { permission_mode: undefined },
  ]) expect(await stop(input(more)), JSON.stringify(more)).toMatchObject(silence)
  for (const text of ['', '{', 'null', '[]', '5', '{}', `{"hook_event_name":"Stop","x":"${'x'.repeat(300_000)}`]) {
    expect(await stop(text), text.slice(0, 20)).toMatchObject(silence)
  }
  for (const event of ['SessionStart', 'PostToolUse', 'stop', '']) {
    expect(await place.installed(['hook', event], { input: JSON.stringify(input()), cwd: repo }), event).toMatchObject(silence)
  }
  for (const folder of [undefined, 'plants']) expect(await stop(input({ cwd: 5 }), { CLAUDE_PROJECT_DIR: folder })).toMatchObject(silence)
  expect(listing(place.vibesquad)).toEqual(before)

  // As the server said last.
  change({ mode: 'off' })
  const off = listing(place.vibesquad)
  expect(await stop()).toMatchObject(silence)
  expect(listing(place.vibesquad)).toEqual(off)
  change({ mode: undefined, gone: true })
  expect(await stop()).toMatchObject(silence)
  change({ mode: 'ask', gone: undefined })
  // Claude Code says which folder in two places.
  expect((await stop(input(), { CLAUDE_PROJECT_DIR: undefined })).stdout).toContain('vibesquad: a quick check')
})

test('a folder that is not a project is never recorded', async () => {
  const other = join(place.home, 'secret work')
  mkdirSync(other)
  const before = listing(place.vibesquad)
  for (let turn = 0; turn < 6; turn++) expect(await stop(input({ cwd: other }), { CLAUDE_PROJECT_DIR: other })).toMatchObject(silence)
  expect(listing(place.vibesquad)).toEqual(before)
})

test('two agents finishing together ask once', async () => {
  ready()
  const all = await Promise.all([stop(), stop(), stop()])
  expect(all.filter(({ stdout }) => stdout)).toHaveLength(1)
  expect(all.map(({ code, stderr }) => [code, stderr])).toEqual(Array(3).fill([0, '']))
})

test('a hook takes under 300 ms, works offline, and exits 0 when its files are damaged', async () => {
  // The smallest of a few, less what Node itself takes: this computer can be busy.
  const fastest = async (work: () => Promise<unknown>) => {
    const times: number[] = []
    for (let tries = 0; tries < 8; tries++) {
      const start = performance.now()
      await work()
      times.push(performance.now() - start)
    }
    return Math.min(...times)
  }
  const node = await fastest(() => place.run(join(place.bin, 'node'), ['-e', '0']))
  change({ since: Date.now() - 60_000 })
  push()
  writeFileSync(moments(), JSON.stringify({ turns: 0 }))
  const whole = await fastest(() => stop())
  expect(whole - node).toBeLessThan(300)
  // It never loads the rest of the helper.
  expect(statSync(join(place.vibesquad, 'current/hook.mjs')).size).toBeLessThan(60_000)
  expect(place.calls('security')).toEqual([])
  expect(existsSync(join(place.vibesquad, 'desk.json'))).toBe(false)
  for (const text of ['', '{', '[]', '{"id":5}']) {
    ready()
    for (const name of ['moments.json', 'project.json']) {
      const whole = readFileSync(join(project(), name))
      writeFileSync(join(project(), name), text)
      expect((await stop()).code, name + text).toBe(0)
      writeFileSync(join(project(), name), whole)
    }
  }
})

test('a program that keeps its end open does not hold the hook up', async () => {
  ready()
  const child = spawn('/bin/sh', ['-c', hooks[0].command], { env: { ...place.env, CLAUDE_PROJECT_DIR: repo }, cwd: repo })
  child.stdin.write('{"hook_event_name":')
  const code = await new Promise((resolve) => child.on('close', resolve))
  child.stdin.destroy()
  expect(code).toBe(0)
})

test('a launcher that was cut off never tells Claude Code to go on', async () => {
  const launcher = join(place.vibesquad, 'bin/vibesquad')
  const whole = readFileSync(launcher)
  for (let length = 0; length < whole.length; length += 250) {
    writeFileSync(launcher, whole.subarray(0, length))
    expect(await stop(input({ stop_hook_active: true })), String(length)).toMatchObject(silence)
  }
})

test('the hook is silent without the helper, and leaves nothing after uninstall', async () => {
  ready()
  await stop()
  expect(existsSync(moments())).toBe(true)
  expect((await place.installed(['uninstall', '--yes'])).code).toBe(0)
  expect(existsSync(place.vibesquad)).toBe(false)
  expect(await stop()).toMatchObject(silence)
  expect(existsSync(place.vibesquad)).toBe(false)
})

test('status says it when a part of the plugin is missing, and setup puts it back', async () => {
  const skill = join(place.vibesquad, 'current/plugin/plugins/vibesquad/skills/vibesquad-post/SKILL.md')
  renameSync(skill, `${skill}.gone`)
  const ran = await place.installed(['status', '--json'])
  expect(JSON.parse(ran.stdout)).toMatchObject({ ok: false, next: 'A part of it is missing. To put it back, run: npx vibesquad.lol' })
  rmSync(`${skill}.gone`)
  expect((await place.cli(dist, ['setup', '--yes'])).code).toBe(0)
  expect(existsSync(skill)).toBe(true)
  expect(JSON.parse((await place.installed(['status', '--json'])).stdout)).toMatchObject({ ok: true })
})

test('the plugin starts the tools with the helper’s launcher, in the project’s folder', async () => {
  const { mcpServers } = JSON.parse(read('.mcp.json'))
  expect(Object.keys(mcpServers)).toEqual(['vibesquad'])
  const command = mcpServers.vibesquad.command.replace('${HOME}', place.home)
  const initialize = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'a test', version: '1' } } }
  const status = { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_status', arguments: {} } }
  const ran = await place.run(command, mcpServers.vibesquad.args, {
    input: [initialize, { jsonrpc: '2.0', method: 'notifications/initialized' }, status].map((one) => `${JSON.stringify(one)}\n`).join(''),
    extra: { CLAUDE_PROJECT_DIR: repo }, cwd: '/',
  })
  expect(ran.stdout).toContain('Plant Parole')
})

test('Antigravity’s hook line prints {} and exits 0 when ~/.vibesquad is gone, and with no PATH at all', async () => {
  rmSync(place.vibesquad, { recursive: true })
  for (const extra of [{}, { PATH: '' }]) {
    expect(await place.run('/bin/sh', ['-c', HOOK_ANTIGRAVITY], { input: '{}', extra })).toMatchObject({ code: 0, stdout: '{}\n' })
  }
})

test('the MCP server in Antigravity’s config starts from a home with spaces and quotes in its name', async () => {
  const { mcpServers } = JSON.parse(read('mcp_config.json'))
  expect(Object.keys(mcpServers)).toEqual(['vibesquad'])
  const { command, args, env } = mcpServers.vibesquad
  expect(place.home).toMatch(/'.* .*"/)
  const initialize = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'a test', version: '1' } } }
  // Antigravity starts it in the plugin's own folder.
  const ran = await place.run(command, args, { input: `${JSON.stringify(initialize)}\n`, extra: env, cwd: pluginFile() })
  expect(JSON.parse(ran.stdout.split('\n')[0]).result.serverInfo).toMatchObject({ name: 'vibesquad' })
})

// Antigravity's input, as it was on 2026-12-20.
const agyInput = (more: object = {}) => ({
  artifactDirectoryPath: '/nowhere', continuationActive: false, conversationId: 'c1', cwd: repo, error: '', executionNum: 0, fullyIdle: true,
  hookEventName: 'Stop', lastUserInput: 'Secret plans', modelName: 'gemini-4-carbon-low', rootConversationId: 'c1',
  terminationReason: 'NO_TOOL_CALL', transcriptPath: '/nowhere/transcript.jsonl', workspacePaths: [repo], ...more,
})
/** Git keeps whole seconds, so a push in the second the project was made wouldn't count. */
const pushLater = () => {
  change({ since: Date.now() - 60_000 })
  push()
}
/** Runs the line from Antigravity's hooks.json, as Antigravity does: in the plugin's folder, here the home. */
const agyStop = (given: object | string = agyInput()) => place.run('/bin/sh', ['-c', HOOK_ANTIGRAVITY], {
  input: typeof given === 'string' ? given : JSON.stringify(given), cwd: place.home,
})

test('Antigravity: a push, then the end of the turn, asks once, in Antigravity’s words', async () => {
  pushLater()
  const ran = await agyStop()
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(JSON.parse(ran.stdout)).toEqual({ decision: 'continue', reason: expect.stringContaining('vibesquad-post skill') })
  expect(JSON.parse((await agyStop()).stdout)).toEqual({})
})

test.each([{ continuationActive: true }, { fullyIdle: false }, { terminationReason: 'USER_CANCELED' }, { terminationReason: 'ERROR' }, { cwd: 'relative', workspacePaths: [] }])(
  'Antigravity: %o never asks, and still answers {}', async (more) => {
    pushLater()
    expect(JSON.parse((await agyStop(agyInput(more))).stdout)).toEqual({})
  },
)

test('Antigravity: the folder comes from workspacePaths when cwd is missing', async () => {
  pushLater()
  expect(JSON.parse((await agyStop(agyInput({ cwd: undefined }))).stdout).decision).toBe('continue')
})

test('Antigravity: a folder that is not a project, or vibesquad turned off there, still answers {}', async () => {
  pushLater()
  const other = join(place.home, 'secret work')
  mkdirSync(other)
  expect(JSON.parse((await agyStop(agyInput({ cwd: other, workspacePaths: [other] }))).stdout)).toEqual({})
  change({ mode: 'off' })
  expect(JSON.parse((await agyStop()).stdout)).toEqual({})
})

test('Antigravity: nothing from lastUserInput or transcriptPath is written anywhere in ~/.vibesquad', async () => {
  pushLater()
  await agyStop()
  const texts = allFileTexts(place.vibesquad)
  expect(texts.length).toBeGreaterThan(3)
  for (const text of texts) expect(text).not.toMatch(/Secret plans|transcript\.jsonl/)
})

test('Claude Code’s own hook line, given Antigravity’s input (after agy plugin import claude), answers as Antigravity expects', async () => {
  pushLater()
  const { stdout } = await place.run('/bin/sh', ['-c', hookLine], { input: JSON.stringify(agyInput()), cwd: place.home })
  expect(JSON.parse(stdout).decision).toBe('continue')
})

const skill = read('skills/vibesquad-post/SKILL.md')
const frontmatter = Object.fromEntries(/^---\n([^]*?)\n---\n/.exec(skill)![1].split('\n').map((line) => line.split(/: (.*)/).slice(0, 2)))

test('the skill may use the tools for the private draft, and what others can see is always asked', () => {
  expect(frontmatter.name).toBe('vibesquad-post')
  expect(frontmatter.description).toContain('vibesquad')
  expect(frontmatter.description.length).toBeLessThanOrEqual(1024)
  const asked = ['setup_project', 'submit_draft']
  expect(frontmatter['allowed-tools'].split(', ').sort()).toEqual(
    tools.map(({ name }) => name).filter((name) => !asked.includes(name)).map((name) => `mcp__plugin_vibesquad_vibesquad__${name}`).sort())
  for (const name of asked) expect(skill).toContain(name)
  for (const [word] of skill.matchAll(/\b[a-z]+_[a-z_]+\b/g)) {
    expect([...tools.map(({ name }) => name), 'posted', 'waiting_for_post', 'waiting_to_connect', 'draft_changed'], word).toContain(word.replace(/^mcp__plugin_vibesquad_vibesquad__/, ''))
  }
})

test('what makes a good post is written once, for the skill and for setup', async () => {
  const { guide } = JSON.parse((await place.cli(dist, ['setup', '--json'])).stdout)
  const shared = skill.slice(skill.indexOf('## Is there something to share?'), skill.indexOf('## Make the draft'))
  expect(shared.length).toBeGreaterThan(1000)
  expect(guide).toContain(shared.trim())
  expect(shared).toContain(`at most ${POST.headlineMax} characters`)
  expect(shared).toContain(`at most ${POST.bodyMax}`)
  // The guide is for an agent without our tools.
  expect(shared).not.toMatch(/_draft|_media|_status/)
})

test('the skill makes no post the normal answer, names what is worth one and what is not, and keeps what is always left out', () => {
  for (const words of [
    '**No post is the normal answer.**', 'someone who has shipped plenty of software', 'A bug fix, a polish, a setting or a refactor.',
    'Something that isn’t there yet.', 'A story that was already posted', '**When the maker asks for a post,**', '**Always leave these out, also when they look harmless:**',
    'Keys, passwords, private addresses', 'Customers, employers, coworkers', 'never make up a number, a user, a reaction or a feature', '**Take no for an answer.**',
  ]) expect(skill).toContain(words)
  // What was posted lately is in what get_status gives.
  expect(skill).toContain('`posted`')
  expect(skill).not.toMatch(/a silly thing|[Mm]ake jokes|a joke or a feeling|how the day felt/)
})

test('the skill says how the maker’s own voice counts, and what counts as feedback', () => {
  for (const words of [
    '`voice`', 'What they said beats how they write, and both beat this section.', 'save_feedback', 'Names and facts in them never go into a draft', 'If one of them told this story, stop, unless the maker asks', 'Only what the maker says to you in the conversation counts',
  ]) expect(skill).toContain(words)
})

test('the skill says what to do with a draft of an earlier day, with drafting off, and with words that tell it to post', () => {
  for (const words of ['earlier day', 'Let my agent draft posts', 'only the maker decides']) expect(skill).toContain(words)
  expect(skill).not.toContain('comes back when there is something new')
})

test('the skill names what the tools take, so an agent that has not read them yet gets it right', () => {
  for (const { name, takes } of tools.filter(({ name }) => ['preview_draft', 'attach_media', 'submit_draft'].includes(name))) {
    const line = skill.split('\n').find((line) => /^(\d\. |Use )/.test(line) && line.includes(`\`${name}\``))
    for (const field of Object.keys(takes)) expect(line, name).toContain(`\`${field.replace('*', '')}\``)
  }
})

test('no word says that friends see a project before there is a post about it', async () => {
  const { guide } = JSON.parse((await place.cli(dist, ['setup', '--json'])).stdout)
  const texts = [skill, guide, readFileSync(join(import.meta.dirname, '../README.md'), 'utf8')]
  for (const text of texts) {
    expect(text).not.toMatch(/[Ff]riends can (still )?see (that|the|its) name|even without a post|see your posts and projects/)
    expect(text).toMatch(/[Oo]nly (you|they|the maker) (can )?sees? (it|a new project|a project made this way)/)
    // A project made on the site can be open already.
    expect(text).toMatch(/post(ing)?[^.]* opens the project to [^.]*couldn’t see it yet/i)
    expect(text).not.toMatch(/address[^.]* for good/)
  }
})

test('the skill says “post it” opens the draft one press from posted, and that the maker presses Post it', () => {
  for (const line of [
    '> Say “post it” and it opens on vibesquad, one press from posted. Or tell me what to change.',
    '- Otherwise: “It’s open on vibesquad. Press Post it when you like it.”',
    '- `waiting_for_post`: it’s open in their browser, one press of Post it from going up.',
  ]) expect(skill.split('\n').map((one) => one.trim())).toContain(line)
  expect(skill).not.toContain('Say “post it”, or tell me what to change.')
  expect(skill).not.toContain('Post it there when you like it.')
})

test('the skill says one thing about a picture that is not there', () => {
  expect(skill).not.toContain('whether there’s a picture')
  expect(skill).toContain('Mention a picture only when there is one')
})

const days = ['big-feature', 'bug-hunt', 'dev-ops-day', 'nothing-to-show', 'client-work']
test('the sample days share no words with the skill, so they can tell whether it works', () => {
  const folder = join(import.meta.dirname, '../samples')
  expect(readdirSync(folder).filter((name) => name !== 'README.md').sort()).toEqual(days.map((day) => `${day}.md`).sort())
  const runs = (text: string) => {
    const words = text.toLowerCase().match(/[\p{L}\p{N}’']+/gu)!
    return words.map((_, at) => words.slice(at, at + 4).join(' ')).filter((run) => run.split(' ').length === 4)
  }
  const inSkill = new Set(runs(skill))
  for (const day of days) {
    const text = readFileSync(join(folder, `${day}.md`), 'utf8')
    expect(runs(text).filter((run) => inSkill.has(run)), day).toEqual([])
    // The name of what they build.
    expect(skill).not.toContain(/^# .*: (\w+)/m.exec(text)![1])
  }
})
