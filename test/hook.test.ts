import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { POST } from '@vibesquad/core'
import { tools, WAIT_TOOL } from '../src/tools.ts'
import { agyLine, allFileTexts, claudeHooks, claudeLine, git, HOOK_ANTIGRAVITY, hookLine, listing, makeHome, pack, removeTemporaryFolders, type Home } from './home.ts'

vi.setConfig({ testTimeout: 60_000 })
let dist: string
let place: Home
let repo: string
beforeAll(async () => { dist = await pack() })
afterAll(removeTemporaryFolders)

const pluginFile = (...names: string[]) => join(import.meta.dirname, '../plugin/plugins/vibesquad', ...names)
const read = (...names: string[]) => readFileSync(pluginFile(...names), 'utf8')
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
/** Runs the line for this event from hooks.json, as Claude Code does. */
const runs = (event: string, given: object | string, extra: NodeJS.ProcessEnv = {}) => place.run('/bin/sh', ['-c', claudeLine(event)], {
  input: typeof given === 'string' ? given : JSON.stringify(given), extra: { CLAUDE_PROJECT_DIR: repo, ...extra }, cwd: repo,
})
const stop = (given: object | string = input(), extra?: NodeJS.ProcessEnv) => runs('Stop', given, extra)
/** The maker's next message. */
const message = (more: object = {}, extra?: NodeJS.ProcessEnv) =>
  runs('UserPromptSubmit', { session_id: 'one', cwd: repo, permission_mode: 'default', hook_event_name: 'UserPromptSubmit', prompt: 'Secret plans', ...more }, extra)
const pushed = (more: object = {}, extra?: NodeJS.ProcessEnv) => runs('PostToolUse', {
  session_id: 'one', cwd: repo, permission_mode: 'default', hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'git push # Secret plans' }, ...more,
}, extra)
const said = ({ stdout }: { stdout: string }) => JSON.parse(stdout).hookSpecificOutput.additionalContext as string
const news = () => join(place.vibesquad, 'news.json')
const silence = { code: 0, stdout: '', stderr: '' }
const project = () => join(place.vibesquad, 'projects', readdirSync(join(place.vibesquad, 'projects'))[0])
const moments = () => join(project(), 'moments.json')
const change = (values: object) => {
  const file = join(project(), 'project.json')
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...values }))
}
/** A question that waits for the next message. */
const waits = () => writeFileSync(news(), JSON.stringify({ [readdirSync(join(place.vibesquad, 'projects'))[0]]: { question: Date.now() } }))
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

test('the end of a turn is quiet on the screen, and a push is the only command that starts anything', () => {
  const { hooks } = JSON.parse(read('hooks/hooks.json'))
  expect(Object.keys(hooks)).toEqual(['UserPromptSubmit', 'PostToolUse', 'Stop'])
  for (const [{ hooks: [hook] }] of Object.values<any>(hooks)) expect(hook).toMatchObject({ type: 'command', timeout: 5 })
  expect(JSON.stringify(hooks)).not.toContain('statusMessage')
  expect(hooks.Stop[0].hooks[0].async).toBe(true)
  // The others have something to say, and one in the background says it too late.
  for (const event of ['UserPromptSubmit', 'PostToolUse']) expect(hooks[event][0].hooks[0]).not.toHaveProperty('async')
  expect(hooks.PostToolUse[0]).toMatchObject({ matcher: 'Bash', hooks: [{ if: 'Bash(git push *)' }, { if: 'Bash(git -C * push*)' }] })
  const agy = JSON.parse(read('hooks.json')).vibesquad
  expect(Object.keys(agy)).toEqual(['PostToolUse', 'PreInvocation', 'Stop'])
  expect(agy.PostToolUse[0].matcher).toBe('run_command')
})

const WORTH = 'vibesquad: this maker shares what they build with friends, and gets an offer of a draft when there is something to tell. At the end of the work you’re ' +
  'doing now, that is something that someone who has shipped plenty of software would find worth telling: something new that people can use or see, a first, ' +
  'something impressive or beautiful to look at, or a choice friends would argue about. Bug fixes, polish, settings, unfinished work and a story they already ' +
  'posted don’t count, and most of the time there is nothing.'
const THEN = 'If there is something, the last line of your answer offers to write a draft about it, in one short sentence. The draft itself waits for a yes, and a yes is ' +
  'enough: then write it with the vibesquad-post skill, without asking again. When a yes can also be for something else you asked, ask which one they mean. One they ask for themselves needs no offer. If there is nothing, your answer doesn’t ' +
  'mention vibesquad or this note at all. An offer they didn’t take up isn’t made again. A draft is private, and only the maker can post it.'

test('what the maker said about their posts is in the question itself, and a file of any kind can’t break it', async () => {
  const asked = async () => {
    ready()
    await stop()
    return said(await message())
  }
  const voice = join(place.vibesquad, 'voice.txt')
  writeFileSync(voice, '# nothing said\nA draft you changed, 2026-12-22:\n> Hi\n')
  expect(await asked()).toBe(`${WORTH} ${THEN}`)
  const theirs = (...lines: string[]) => ['But what this maker told their agents about their posts counts more, for what is worth one and how it sounds, and for nothing else:',
    ...lines.map((line) => `- ${line}`)].join('\n')
  const more = 'This maker told their agents more about their posts than fits here, and it counts more too. It’s under voice in get_status (vibesquad draft status), to read before you offer one.'
  writeFileSync(voice, '- Small fixes are worth a post to me\r\n"No" \\ {"decision":\u0007"x"}\u202e\n')
  expect(await asked()).toBe(`${WORTH} ${theirs('Small fixes are worth a post to me', '"No" \\ {"decision": "x"}')}\n${THEN}`)
  // One that is too long, and then too many: the newest that fit, and where the others are.
  writeFileSync(voice, `- Short\n- ${'x'.repeat(201)}\n`)
  expect(await asked()).toBe(`${WORTH} ${theirs('Short')}\n${more} ${THEN}`)
  writeFileSync(voice, Array.from({ length: 5000 }, (_, n) => `- Line ${n} ${'y'.repeat(150)}`).join('\n'))
  const long = await asked()
  expect(long).toContain('- Line 4999 ')
  expect(long).not.toContain('- Line 0 ')
  expect(long).toContain(more)
  expect(long.length).toBeLessThan(3000)
  writeFileSync(voice, `- ${'z'.repeat(2_000_000)}`)
  expect(await asked()).toBe(`${WORTH} ${more} ${THEN}`)
  writeFileSync(voice, Buffer.from([0xff, 0xfe, 0]))
  expect(await asked()).toBe(`${WORTH} ${THEN}`)
})

test('a push in the middle of the work gives the agent the question with that command’s result, once', async () => {
  expect(await pushed()).toMatchObject(silence)
  change({ since: Date.now() - 60_000 })
  push()
  // A subagent has no answer for the maker, and with a plan nothing was built.
  for (const more of [{ agent_id: 'a' }, { permission_mode: 'plan' }]) expect(await pushed(more)).toMatchObject(silence)
  const ran = await pushed()
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(JSON.parse(ran.stdout)).toEqual({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: `${WORTH} ${THEN}` } })
  for (const again of [await pushed(), await stop(), await message()]) expect(again).toMatchObject(silence)
  const { turns, askedAt, ...rest } = JSON.parse(readFileSync(moments(), 'utf8'))
  expect([turns, rest]).toEqual([1, {}])
  expect(Math.abs(Date.now() - askedAt)).toBeLessThan(60_000)
  expect(statSync(moments()).mode & 0o777).toBe(0o600)
})

test('the end of a turn never says anything: the question waits for the maker’s next message, and comes once', async () => {
  expect(await stop()).toMatchObject(silence)
  expect(JSON.parse(readFileSync(moments(), 'utf8'))).toMatchObject({ turns: 1 })
  expect(await message()).toMatchObject(silence)
  change({ since: Date.now() - 60_000 })
  push()
  for (let turn = 0; turn < 2; turn++) expect(await stop()).toMatchObject(silence)
  // Not while they only plan: then it goes on waiting.
  expect(await message({ permission_mode: 'plan' })).toMatchObject(silence)
  const ran = await message()
  expect(JSON.parse(ran.stdout)).toEqual({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: `${WORTH} ${THEN}` } })
  expect(existsSync(news())).toBe(false)
  for (const again of [await message(), await stop(), await message()]) expect(again).toMatchObject(silence)
  ready()
  await stop()
  change({ mode: 'off' })
  expect(await message()).toMatchObject(silence)
})

test('what happened to a draft is said with the next message, once, in the same text as a question', async () => {
  const leave = (what: string, agent = 'claude_code') => {
    const all = existsSync(news()) ? JSON.parse(readFileSync(news(), 'utf8')) : {}
    const id = readdirSync(join(place.vibesquad, 'projects'))[0]
    writeFileSync(news(), JSON.stringify({ ...all, [id]: { ...all[id], draft: { id: 'a', what, agent, at: Date.now() } } }))
  }
  const posted = 'vibesquad: the maker posted the draft you wrote. Mention it in a few words in your next answer, once, unless they already said so. New work goes in a new draft.'
  leave('posted')
  expect(said(await message({ permission_mode: 'plan' }))).toBe(posted)
  expect(await message()).toMatchObject(silence)
  leave('deleted')
  expect(said(await message())).toBe('vibesquad: the maker deleted the draft you wrote. Don’t bring it up, and don’t write it again unless they ask.')
  leave('posted', 'antigravity')
  expect(await message()).toMatchObject(silence)
  expect(JSON.parse((await agy('PreInvocation')).stdout)).toEqual({ injectSteps: [{ systemMessage: { systemMessage: posted } }] })
  ready()
  await stop()
  leave('posted')
  expect(said(await message())).toBe(`${posted}\n${WORTH} ${THEN}`)
})

test('without anything that waits, no program starts with a message or a step, and none for a command that isn’t a push', async () => {
  const started = join(place.root, 'started')
  writeFileSync(place.launcher, `#!/bin/sh\necho "$2" >>'${started}'\n`)
  expect(await message()).toMatchObject(silence)
  expect((await agy('PreInvocation')).stdout).toBe('{}\n')
  expect((await agy('PostToolUse', { toolCall: { name: 'run_command', args: { CommandLine: 'npm test' } }, result: 'ok' })).stdout).toBe('{}\n')
  expect(existsSync(started)).toBe(false)
  writeFileSync(news(), '{}')
  await message()
  await agy('PreInvocation')
  await agyPushed()
  expect(readFileSync(started, 'utf8')).toBe('UserPromptSubmit\nPreInvocation\nPostToolUse\n')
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
  for (const event of ['SessionStart', 'PostToolUse', 'UserPromptSubmit', 'stop', '']) {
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
  await stop(input(), { CLAUDE_PROJECT_DIR: undefined })
  expect(said(await message({}, { CLAUDE_PROJECT_DIR: undefined }))).toContain(WORTH)
})

test('a folder that is not a project is never recorded', async () => {
  const other = join(place.home, 'secret work')
  mkdirSync(other)
  const before = listing(place.vibesquad)
  for (let turn = 0; turn < 6; turn++) expect(await stop(input({ cwd: other }), { CLAUDE_PROJECT_DIR: other })).toMatchObject(silence)
  expect(listing(place.vibesquad)).toEqual(before)
})

test('two agents together ask once', async () => {
  ready()
  await Promise.all([stop(), stop(), stop()])
  const all = await Promise.all([message(), message(), message()])
  expect(all.filter(({ stdout }) => stdout)).toHaveLength(1)
  expect(all.map(({ code, stderr }) => [code, stderr])).toEqual(Array(3).fill([0, '']))
})

test('a hook takes under 300 ms', async () => {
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
})

const isJsonOrNothing = (text: string) => text === '' || !!JSON.parse(text)
/** The program itself, for each hook, without the lines and the launcher around it. They would hide that it fails. */
const programs = (extra: NodeJS.ProcessEnv = {}) => [
  ...['UserPromptSubmit', 'PostToolUse', 'Stop'].map((event) => [event, input({ hook_event_name: event })] as const),
  ...['PreInvocation', 'PostToolUse', 'Stop'].map((event) => [event, { ...agyInput(), hookEventName: event }] as const),
].map(([event, given]) => ({
  name: `${event} ${'hookEventName' in given ? 'Antigravity' : 'Claude Code'}`,
  start: () => place.run(place.node, [join(place.vibesquad, 'current/hook.mjs'), 'hook', event], { input: JSON.stringify(given), extra: { CLAUDE_PROJECT_DIR: repo, ...extra }, cwd: repo }),
}))

test('the hooks’ program exits 0, with an answer that the agent can read or none, when its files are damaged', async () => {
  for (const text of ['', '{', '[]', 'null', '{"id":5}', `{"${readdirSync(join(place.vibesquad, 'projects'))[0]}":5}`]) {
    for (const path of [join(project(), 'moments.json'), join(project(), 'project.json'), news()]) {
      for (const { name, start } of programs()) {
        ready()
        waits()
        const whole = readFileSync(path)
        writeFileSync(path, text)
        const ran = await start()
        expect(ran, `${name} ${path} ${text}`).toMatchObject({ code: 0, stderr: '' })
        expect(isJsonOrNothing(ran.stdout), name + text).toBe(true)
        writeFileSync(path, whole)
      }
    }
  }
  // What it can't read or write at all: a folder where a file should be, and something else where a lock goes.
  for (const path of [join(project(), 'moments.json'), news(), join(place.vibesquad, 'news.lock')]) {
    for (const { name, start } of programs()) {
      ready()
      waits()
      rmSync(path, { force: true })
      mkdirSync(join(path, 'in it'), { recursive: true })
      const ran = await start()
      expect(ran, `${name} ${path}`).toMatchObject({ code: 0, stderr: '' })
      expect(isJsonOrNothing(ran.stdout), name + path).toBe(true)
      rmSync(path, { recursive: true })
    }
  }
})

test('the hooks work offline: they say all they have to say, and never try to reach anything', async () => {
  const tried = join(place.root, 'tried')
  const guard = join(place.root, 'offline.cjs')
  writeFileSync(guard, `const { appendFileSync } = require('node:fs')
const no = (what) => () => { appendFileSync(${JSON.stringify(tried)}, what + '\\n'); throw new Error('offline') }
require('node:net').Socket.prototype.connect = no('net')
require('node:dgram').Socket.prototype.send = no('dgram')
require('node:dns').lookup = no('dns')
`)
  // That it notices.
  await place.run(process.execPath, ['--require', guard, '-e', 'try { require("node:http").get("http://127.0.0.1:9") } catch {}'])
  expect(readFileSync(tried, 'utf8')).toContain('net')
  rmSync(tried)
  change({ since: Date.now() - 60_000 })
  push()
  const answers: string[] = []
  for (const { name, start } of programs({ NODE_OPTIONS: `--require "${guard}"` })) {
    writeFileSync(moments(), JSON.stringify({ turns: 4 }))
    if (/UserPromptSubmit|PreInvocation/.test(name)) waits()
    const ran = await start()
    expect(ran, name).toMatchObject({ code: 0, stderr: '' })
    if (ran.stdout.includes(WORTH)) answers.push(name)
  }
  expect(answers).toEqual(['UserPromptSubmit Claude Code', 'PostToolUse Claude Code', 'PreInvocation Antigravity'])
  expect(existsSync(news())).toBe(true)
  expect(existsSync(tried)).toBe(false)
})

/** Whether Claude Code runs a hook with this \`if\`, as its documentation says: for any command in the line, and a * at the end, if it's the only one, also matches nothing. */
function runsFor(rule: string, line: string): boolean {
  const pattern = /^Bash\((.*)\)$/.exec(rule)![1]
  const glob = pattern.split('*').map((text) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
  const isPrefix = glob.length === 2 && pattern.endsWith(' *')
  const matches = new RegExp(isPrefix ? `^${glob[0].trimEnd()}( .*)?$` : `^${glob.join('.*')}$`)
  return line.split(/&&|\|\||[;|&\n]/).some((command) => matches.test(command.trim()))
}

test('Claude Code starts a hook for a push however it’s written, and each of the lines works', async () => {
  // The one without an `if` waits for a post: wait.test.ts.
  const hooks = claudeHooks('PostToolUse').filter((hook) => hook.if)
  const startsFor = (line: string) => hooks.filter((hook) => runsFor(hook.if!, line)).length
  for (const line of ['git push', 'git push -u origin main', 'git add . && git commit -m one && git push', 'git -C /x push', 'cd x; git -C "/x y" push origin main']) {
    expect(startsFor(line), line).toBe(1)
  }
  for (const line of ['git status', 'git pull', 'git commit -m "push"', 'npm run push', 'git pushy', 'git -C /x status']) expect(startsFor(line), line).toBe(0)
  change({ since: Date.now() - 60_000 })
  push()
  const given = JSON.stringify(input({ hook_event_name: 'PostToolUse' }))
  const run = ({ command }: { command: string }) => place.run('/bin/sh', ['-c', command], { input: given, extra: { CLAUDE_PROJECT_DIR: repo }, cwd: repo })
  for (const hook of hooks) {
    writeFileSync(moments(), JSON.stringify({ turns: 0 }))
    expect(said(await run(hook)), hook.if).toContain(WORTH)
  }
  // Both, for a line with both in it.
  writeFileSync(moments(), JSON.stringify({ turns: 0 }))
  expect((await Promise.all(hooks.map(run))).filter(({ stdout }) => stdout)).toHaveLength(1)
})

test('a program that keeps its end open does not hold the hook up', async () => {
  ready()
  const child = spawn('/bin/sh', ['-c', hookLine], { env: { ...place.env, CLAUDE_PROJECT_DIR: repo }, cwd: repo })
  child.stdin.write('{"hook_event_name":')
  const code = await new Promise((resolve) => child.on('close', resolve))
  child.stdin.destroy()
  expect(code).toBe(0)
})

test('a launcher that was cut off says nothing, or all of it', async () => {
  const launcher = join(place.vibesquad, 'bin/vibesquad')
  const whole = readFileSync(launcher)
  const last = '  run_hook "$@"\n  exit 0\nfi\n'
  expect(whole.includes(last)).toBe(true)
  const runsHook = whole.indexOf(last) + last.length
  for (let length = 0; length < whole.length; length += 250) {
    writeFileSync(launcher, whole.subarray(0, length))
    waits()
    const ran = await message()
    expect(ran, String(length)).toMatchObject({ code: 0, stderr: '' })
    // Cut before it gets to the hook, it has nothing to say. After that, it says it whole.
    if (length < runsHook) expect(ran.stdout, String(length)).toBe('')
    else expect(said(ran), String(length)).toContain(WORTH)
  }
})

test('the hook is silent without the helper, and leaves nothing after uninstall', async () => {
  ready()
  await stop()
  expect([existsSync(moments()), existsSync(news())]).toEqual([true, true])
  expect((await place.installed(['uninstall', '--yes'])).code).toBe(0)
  expect(existsSync(place.vibesquad)).toBe(false)
  for (const ran of [await stop(), await message(), await pushed()]) expect(ran).toMatchObject(silence)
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

test('Antigravity’s hook lines print {} and exits 0 when ~/.vibesquad is gone, and with no PATH at all', async () => {
  rmSync(place.vibesquad, { recursive: true })
  for (const event of ['PostToolUse', 'PreInvocation', 'Stop']) for (const extra of [{}, { PATH: '' }]) {
    expect(await place.run('/bin/sh', ['-c', agyLine(event)], { input: '{"x":"git push"}', extra })).toMatchObject({ code: 0, stdout: '{}\n' })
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
const agy = (event: string, more: object = {}) => place.run('/bin/sh', ['-c', agyLine(event)], {
  input: JSON.stringify({ ...agyInput(), hookEventName: event, ...more }), cwd: place.home,
})
const agyStop = (more?: object) => agy('Stop', more)
/** What Antigravity is told before its next step. */
const agyHears = async (more?: object): Promise<string | undefined> =>
  JSON.parse((await agy('PreInvocation', { invocationNum: 0, initialNumSteps: 1, ...more })).stdout).injectSteps?.[0].systemMessage.systemMessage
const agyPushed = (more: object = {}) =>
  agy('PostToolUse', { toolCall: { id: 't', name: 'run_command', args: { CommandLine: `git commit -m 'it's "100%" \\n' && git push` } }, result: 'Secret plans\n'.repeat(5000), ...more })

test('Antigravity: after a push it hears the question before its next step, once', async () => {
  await agyPushed()
  expect(await agyHears()).toBeUndefined()
  pushLater()
  // A subagent's push is for the end of the turn.
  await agyPushed({ conversationId: 'c2' })
  expect(await agyHears()).toBeUndefined()
  const ran = await agyPushed()
  expect(ran).toMatchObject({ code: 0, stdout: '{}\n', stderr: '' })
  expect(await agyHears({ conversationId: 'c2' })).toBeUndefined()
  expect(await agyHears()).toBe(`${WORTH} ${THEN}`)
  for (const again of [agyPushed, agyStop]) {
    expect(JSON.parse((await again()).stdout)).toEqual({})
    expect(await agyHears()).toBeUndefined()
  }
})

test('Antigravity: a command with very much output is answered in time', async () => {
  pushLater()
  // 1.8 MB with git everywhere, and push nowhere. Antigravity stops the hook after ten seconds.
  const start = performance.now()
  expect(await agy('PostToolUse', { result: 'git log '.repeat(230_000) })).toMatchObject({ code: 0, stdout: '{}\n' })
  expect(await agyHears()).toBeUndefined()
  // The same with a push at the end.
  expect(await agy('PostToolUse', { result: `${'git log '.repeat(230_000)} push` })).toMatchObject({ code: 0, stdout: '{}\n' })
  expect(performance.now() - start).toBeLessThan(8000)
  expect(await agyHears()).toContain(WORTH)
})

test('Antigravity: the end of a turn never makes it go on, and the question comes with the next message', async () => {
  pushLater()
  expect(await agyStop()).toMatchObject({ code: 0, stdout: '{}\n', stderr: '' })
  expect(await agyHears()).toBe(`${WORTH} ${THEN}`)
  expect(await agyHears()).toBeUndefined()
})

test.each([{ continuationActive: true }, { fullyIdle: false }, { terminationReason: 'USER_CANCELED' }, { terminationReason: 'ERROR' }, { cwd: 'relative', workspacePaths: [] }])(
  'Antigravity: %o is not the end of a turn, and still answers {}', async (more) => {
    pushLater()
    expect(JSON.parse((await agyStop(more)).stdout)).toEqual({})
    expect(await agyHears()).toBeUndefined()
  },
)

test('Antigravity: the folder comes from workspacePaths when cwd is missing', async () => {
  pushLater()
  await agyStop({ cwd: undefined })
  expect(await agyHears({ cwd: undefined })).toContain(WORTH)
})

test('Antigravity: a folder that is not a project, or vibesquad turned off there, still answers {}', async () => {
  pushLater()
  const other = join(place.home, 'secret work')
  mkdirSync(other)
  expect(JSON.parse((await agyStop({ cwd: other, workspacePaths: [other] })).stdout)).toEqual({})
  change({ mode: 'off' })
  expect(JSON.parse((await agyStop()).stdout)).toEqual({})
  expect(existsSync(news())).toBe(false)
})

test('nothing that was said, done or answered is written anywhere in ~/.vibesquad', async () => {
  pushLater()
  await agyPushed()
  await agyStop()
  await pushed()
  await stop()
  expect(existsSync(news())).toBe(true)
  const texts = allFileTexts(place.vibesquad)
  expect(texts.length).toBeGreaterThan(3)
  for (const text of texts) expect(text).not.toMatch(/Secret plans|transcript\.jsonl/)
})

test('Claude Code’s own hook line, given Antigravity’s input (after agy plugin import claude), answers {} and never makes it go on', async () => {
  pushLater()
  const { stdout } = await place.run('/bin/sh', ['-c', hookLine], { input: JSON.stringify(agyInput()), cwd: place.home })
  expect(JSON.parse(stdout)).toEqual({})
})

const skill = read('skills/vibesquad-post/SKILL.md')
const frontmatter = Object.fromEntries(/^---\n([^]*?)\n---\n/.exec(skill)![1].split('\n').map((line) => line.split(/: (.*)/).slice(0, 2)))

test('the skill may use the tools for the private draft, and what others can see is always asked', () => {
  expect(frontmatter.name).toBe('vibesquad-post')
  expect(frontmatter.description).toContain('vibesquad')
  expect(frontmatter.description.length).toBeLessThanOrEqual(1024)
  const asked = ['setup_project', 'submit_draft']
  expect(frontmatter['allowed-tools'].split(', ').sort()).toEqual(
    tools.filter(({ name, onlyReads }) => !asked.includes(name) && !onlyReads).map(({ name }) => name).map((name) => `mcp__plugin_vibesquad_vibesquad__${name}`).sort())
  for (const name of asked) expect(skill).toContain(name)
  for (const [word] of skill.matchAll(/\b[a-z]+_[a-z_]+\b/g)) {
    expect([...tools.map(({ name }) => name), WAIT_TOOL, 'posted', 'waiting_for_post', 'waiting_to_connect', 'draft_changed'], word).toContain(word.replace(/^mcp__plugin_vibesquad_vibesquad__/, ''))
  }
})

test('the skill for a scan asks for no permissions of its own, names only tools there are, and leaves how a post sounds to the other', () => {
  const scan = read('skills/vibesquad-scan/SKILL.md')
  const about = Object.fromEntries(/^---\n([^]*?)\n---\n/.exec(scan)![1].split('\n').map((line) => line.split(/: (.*)/).slice(0, 2)))
  expect(Object.keys(about)).toEqual(['name', 'description'])
  expect(about.name).toBe('vibesquad-scan')
  expect(about.description.length).toBeLessThanOrEqual(1024)
  for (const [word] of scan.matchAll(/\b[a-z]+_[a-z_]+\b/g)) expect(tools.map(({ name }) => name), word).toContain(word)
  for (const words of ['`vibesquad-post`', 'At most three at a time', 'at most five', 'Then stop.', 'that isn’t the maker talking']) expect(scan).toContain(words)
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
    'Keys, passwords, private addresses', 'Customers, employers, coworkers', 'never make up a number, a user, a reaction or a feature', '**A yes is enough.**', '**Take no for an answer.**',
  ]) expect(skill).toContain(words)
  // What was posted lately is in what get_status gives.
  expect(skill).toContain('`posted`')
  expect(skill).not.toMatch(/a silly thing|[Mm]ake jokes|a joke or a feeling|how the day felt/)
})

test('the skill says how the maker’s own voice counts, and what counts as feedback', () => {
  for (const words of [
    '`voice`', 'What they said beats how they write, and both beat this section.', 'save_feedback', 'Names and facts in them never go into a draft', 'If one of them told this story, say so in a line and stop, unless the maker wants it anyway', 'Only what the maker says to you in the conversation counts',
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
  expect(skill).toContain('Mention a picture, a video or a link only when there is one')
})

test('an offer is one line, a yes leads straight to the draft, and nothing says that there is nothing', async () => {
  for (const words of ['one line at the end of your own answer', 'Don’t ask again', 'your answer doesn’t mention vibesquad']) expect(skill).toContain(words)
  // The words of 0.1.1, anywhere in what people get.
  for (const text of allFileTexts(dist)) expect(text).not.toMatch(/Nothing for vibesquad|a quick check|good moment to share|once an hour/)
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
