import {
  chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { buildPackage, stampOf } from '../build.ts'
import { AGENT_WAIT } from '../src/connect-now.ts'
import { commandOf, tools } from '../src/tools.ts'
import { checkStandIns, hookLine, listing, makeHome, pack, projectId, quote, removeTemporaryFolders, runningIn, temporaryFolder, type Home } from './home.ts'

const PLUGIN = 'vibesquad@vibesquad'

let one: string
let two: string
let three: string
let place: Home
vi.setConfig({ testTimeout: 30_000 })
beforeAll(async () => { [one, two, three] = await Promise.all([pack('0.1.0'), pack('0.2.0'), pack('0.10.0')]) })
beforeEach(() => {
  place = makeHome()
  // Claude Code on its own. With Antigravity too, it is in antigravity.test.ts.
  place.set('agy-broken')
})
// The desk that an agent's setup started, to open its Connect link.
afterEach(() => {
  for (const pid of runningIn(place.root)) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // It ended by itself.
    }
  }
})
afterAll(removeTemporaryFolders)

const setup = async (from = one, ...more: string[]) => {
  const ran = await place.cli(from, ['setup', '--yes', ...more])
  expect(ran, ran.stderr + place.log()).toMatchObject({ code: 0, stderr: '' })
  return ran
}
const hook = () => place.installed(['hook', 'Stop'], { input: '{}' })
const silence = { code: 0, stdout: '', stderr: '' }
const versions = () => readdirSync(join(place.vibesquad, 'versions')).sort()
/** An agent's setup on a computer that isn't connected makes a Connect link, and starts the desk to open it. */
const LINK_LINE = /Give the maker this link to connect this computer to their vibesquad account: http:\/\/127\.0\.0\.1:\d+\/c\/[\w-]{43}/
const besidesConnecting = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).filter(([name]) => !/(^|\.vibesquad\/)(connect|desk)\.json$/.test(name)))
const version = async () => (await place.installed(['--version'])).stdout.trim()

// Connect at setup.
const CONNECT_LINK = /^http:\/\/127\.0\.0\.1:\d+\/c\/[\w-]{43}$/
const ADD = 'Add vibesquad to Claude Code? [Y/n] '
const CONNECT = 'Connect this computer to your vibesquad account? [Y/n] '
const WAITING = 'Waiting for you to press Connect in your browser. Ctrl+C skips this, and your first post will ask again.'
const DRAFTS = 'May Claude Code write private drafts, with pictures from this computer, and remember how you want your posts, without asking each time? Creating a project and posting will still ask. [y/N] '
const FIRST_POST = 'Not connected to an account yet. Your first post connects this computer.'
/** What pressing Connect leaves behind: the key, and whose account it is. */
function connectAsMaya(): void {
  const file = join(place.vibesquad, 'connect.json')
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { links: [] }
  writeFileSync(file, JSON.stringify({ ...saved, account: { api: 'http://127.0.0.1:9', handle: 'maya' } }))
  mkdirSync(join(place.vibesquad, 'keys'), { recursive: true, mode: 0o700 })
  writeFileSync(join(place.vibesquad, 'keys/127.0.0.1_9'), `vsk_${'a'.repeat(43)}`, { mode: 0o600 })
}
/** What an agent is told after the link: to wait for the maker, and how. */
const AGENT_WAITS = 'Then run ~/.vibesquad/bin/vibesquad connect --wait (allow it up to 10 minutes). It ends as soon as they press Connect. ' +
  'If it’s cut off, run ~/.vibesquad/bin/vibesquad status to check.'
/** What an agent is told once this computer is connected. */
const OFFER = 'Tell the maker this computer is connected, and offer to set up this folder as a vibesquad project (setup_project).'
const opened = () => place.calls('open').map(({ args }) => args.at(-1))
const inOrder = (text: string, ...parts: string[]) => {
  const at = parts.map((part) => text.indexOf(part))
  expect(at.every((one) => one >= 0), JSON.stringify(text)).toBe(true)
  expect(at, text).toEqual([...at].sort((a, b) => a - b))
}

test('a test that would run the real claude or npm, or open the real keychain, stops instead', () => {
  const real = temporaryFolder()
  for (const name of ['claude', 'npm']) {
    writeFileSync(join(real, name), '', { mode: 0o755 })
    expect(() => checkStandIns({ ...place.env, PATH: `${real}:${place.bin}` }, place.root)).toThrow(`the real ${name}`)
    rmSync(join(place.bin, name))
    expect(() => checkStandIns({ ...place.env, PATH: `${place.bin}:${real}` }, place.root)).toThrow(`the real ${name}`)
    rmSync(join(real, name))
  }
  expect(() => checkStandIns({ ...place.env, HOME: '/somewhere/else' }, place.root)).toThrow('HOME')
  expect(() => checkStandIns({ ...place.env, VIBESQUAD_KEY_STORE: undefined }, place.root)).toThrow('the real keychain')
})

test('setup says what it added, how to take it out and what to do next', async () => {
  const added = `This takes a few seconds.

vibesquad is in Claude Code.

Added:
  The vibesquad plugin in Claude Code
  A small helper in ~/.vibesquad
To take it out again: ~/.vibesquad/bin/vibesquad uninstall
`
  const { stdout } = await setup()
  const [before, after] = stdout.split('\nguide:\n')
  expect(before.replace(LINK_LINE, '<link>')).toBe(`${added}
You can write a first draft right now, with the commands in \`guide\`. vibesquad's own tools load once the maker does this:
If Claude Code is open, type /reload-plugins in it.
<link>
Then run ~/.vibesquad/bin/vibesquad connect --wait (allow it up to 10 minutes). It ends as soon as they press Connect. If it’s cut off, run ~/.vibesquad/bin/vibesquad status to check.

May Claude Code write private drafts, with pictures from this computer, and remember how you want your posts, without asking each time? Creating a project and posting will still ask.
Ask the maker this, in these words. Only after a clear yes to this question, run: ~/.vibesquad/bin/vibesquad drafts allow claude
`)
  expect(after).toContain('~/.vibesquad/bin/vibesquad draft preview --headline')
  expect(place.claudeChanges()).toEqual([`marketplace add ${join(place.vibesquad, 'current/plugin')}`, `install ${PLUGIN}`])
  expect(readlinkSync(join(place.vibesquad, 'current'))).toBe('versions/0.1.0')
  expect(await version()).toBe('0.1.0')
  expect(place.log()).toMatch(/ setup: vibesquad 0\.1\.0 is installed\.\n$/)
})

test('everything setup makes is only for its owner', async () => {
  await setup()
  for (const [name, what] of Object.entries(listing(place.vibesquad))) {
    const wanted = name === 'bin/vibesquad' ? /^file 700 / : /^(folder 700$|file 600 |link to )/
    expect(`${name}: ${what}`).toMatch(new RegExp(`: ${wanted.source.slice(1)}`))
  }
  expect(statSync(place.vibesquad).mode & 0o777).toBe(0o700)
})

test('setup twice changes nothing the second time', async () => {
  await setup()
  const before = besidesConnecting(listing(place.home))
  const changes = place.claudeChanges()
  const { stdout } = await setup()
  expect(stdout).toContain('vibesquad 0.1.0 is in Claude Code.\nNothing to do. It was already set up.')
  expect((await place.installed(['setup', '--yes'])).code).toBe(0)
  // Only a new Connect link.
  expect(besidesConnecting(listing(place.home))).toEqual(before)
  expect(place.claudeChanges()).toEqual(changes)
  expect(place.calls('npm')).toHaveLength(1)
})

test('setup only touches ~/.vibesquad and Claude Code’s plugin list', async () => {
  mkdirSync(join(place.home, '.claude'))
  writeFileSync(join(place.home, '.claude', 'settings.json'), '{"model":"opus"}')
  writeFileSync(join(place.home, '.npmrc'), 'fund=false\n')
  const before = listing(place.root)
  await setup()
  const after = listing(place.root)
  const inHome = place.home.slice(place.root.length + 1)
  const touched = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((name) => before[name] !== after[name])
  for (const name of touched) {
    expect([`${inHome}/.vibesquad`, `${inHome}/.claude/plugins`, 'stand-in/calls.jsonl', 'stand-in/desk-environment'].some((ours) => `${name}/`.startsWith(`${ours}/`)), name).toBe(true)
  }
})

test('setup --json answers with what is there, what is missing and what is next', async () => {
  const good = await place.cli(one, ['setup', '--json'])
  expect(good).toMatchObject({ code: 0, stderr: '' })
  const { guide, askTheMaker: _, connect, ...rest } = JSON.parse(good.stdout)
  expect(connect.next).toMatch(LINK_LINE)
  expect(rest).toEqual({
    ok: true, needs: [],
    next: "You can write a first draft right now, with the commands in `guide`. vibesquad's own tools load once the maker does this:\nIf Claude Code is open, type /reload-plugins in it.",
    installed: ['The vibesquad plugin in Claude Code', 'A small helper in ~/.vibesquad'],
  })
  // An agent without our tools can go on from here: every command is in it, with what it has to be given.
  for (const tool of tools) {
    const [command, { takes }] = [commandOf(tool), tool]
    const line = guide.split('\n').find((line: string) => line.startsWith(`~/.vibesquad/bin/vibesquad ${command} `))
    expect(line, command).toContain('--json')
    for (const name of Object.keys(takes)) if (name.endsWith('*')) expect(line).toContain(`--${name.slice(0, -1)} `)
  }
  place.set('claude-broken')
  const bad = await place.cli(one, ['setup', '--json'])
  expect(bad).toMatchObject({ code: 1, stderr: '' })
  expect(JSON.parse(bad.stdout)).toMatchObject({ ok: false, installed: [], needs: ['The claude or agy command'], guide: '' })
})

test.each(['is not there', 'is a stand-in that does nothing'])('setup without Claude Code installed says so and changes nothing: it %s', async (how) => {
  if (how === 'is not there') rmSync(join(place.bin, 'claude'))
  else place.set('claude-broken')
  const before = listing(place.home)
  const ran = await place.cli(one, ['setup', 'claude', '--yes'])
  expect(ran).toMatchObject({ code: 1, stdout: '' })
  expect(ran.stderr).toContain("vibesquad couldn't find a `claude` command that works, so nothing was changed.")
  expect(ran.stderr).toMatch(/app.*https:\/\/code\.claude\.com\/docs\/en\/setup.*alias/s)
  expect(listing(place.home)).toEqual(before)
})

test('an update swaps in the new version and keeps the one before until the next update', async () => {
  await setup(one)
  const { stdout } = await setup(two)
  expect(stdout).toContain('vibesquad is now version 0.2.0.\nvibesquad was updated. Ask the maker to do this, to use it:\nIf Claude Code is open, type /reload-plugins in it.\n')
  // Nobody asked for a draft, and the tools that are open are still the old ones.
  expect(stdout).not.toMatch(/You can write|restart|take it out/i)
  expect([await version(), versions()]).toEqual(['0.2.0', ['0.1.0', '0.2.0']])
  expect(place.claudeChanges().slice(2)).toEqual(['marketplace update vibesquad', `update ${PLUGIN}`])
  expect(place.claudeLists().plugins).toMatchObject([{ id: PLUGIN, version: '0.2.0' }])
  expect(JSON.parse((await setup(three, '--json')).stdout).next).toBe('vibesquad was updated. Ask the maker to do this, to use it:\nIf Claude Code is open, type /reload-plugins in it.')
  expect([await version(), versions()]).toEqual(['0.10.0', ['0.10.0', '0.2.0']])
})

test('a trial version gives way to the version it was for, with its plugin and its desk, and never comes back over it', async () => {
  const [trial, real] = await Promise.all([pack('0.1.1-trial'), pack('0.1.1')])
  await setup(trial)
  const desk = () => JSON.parse(readFileSync(join(place.vibesquad, 'desk.json'), 'utf8')).version
  expect([await version(), desk()]).toEqual(['0.1.1-trial', '0.1.1-trial'])
  expect((await setup(real)).stdout).toContain('vibesquad is now version 0.1.1.')
  expect([await version(), desk(), place.claudeLists().plugins[0].version]).toEqual(['0.1.1', '0.1.1', '0.1.1'])
  expect((await setup(trial)).stdout).toContain('You already have vibesquad 0.1.1, which is newer than this one (0.1.1-trial), so that one stays.')
  expect(await version()).toBe('0.1.1')
})

const stampIn = (folder: string, file = '.mcp.json') =>
  JSON.parse(readFileSync(join(folder, 'plugin/plugins/vibesquad', file), 'utf8')).mcpServers.vibesquad.env.VIBESQUAD_BUILD

test('each build has its own stamp in the settings of its tools, so a reload in Claude Code starts them again', async () => {
  const stamp = stampIn(one)
  expect(stamp).toMatch(/^[0-9a-f]{16}$/)
  expect(stampIn(one, 'mcp_config.json')).toBe(stamp)
  // Only what is in the build counts, and not when or where it was made.
  expect(stampIn(await pack('0.1.0'))).toBe(stamp)
  expect(stampIn(two)).not.toBe(stamp)
  const folder = join(temporaryFolder(), 'dist')
  cpSync(one, folder, { recursive: true })
  const before = stampOf(folder, 'the program')
  expect(stampOf(folder, 'another program')).not.toBe(before)
  writeFileSync(join(folder, 'launcher.sh'), '# changed')
  expect(stampOf(folder, 'the program')).not.toBe(before)
})

test('a build with the same number and other files takes the place of the one that is there, with its stamp', async () => {
  await setup(one)
  const other = join(temporaryFolder(), 'dist')
  cpSync(one, other, { recursive: true })
  const config = join(other, 'plugin/plugins/vibesquad/.mcp.json')
  writeFileSync(config, readFileSync(config, 'utf8').replace(stampIn(one), 'f'.repeat(16)))
  expect((await setup(other)).stdout).toContain('/reload-plugins')
  expect(stampIn(join(place.vibesquad, 'current'))).toBe('f'.repeat(16))
  // An agent that is open can still be using the one before.
  expect([await version(), versions()]).toEqual(['0.1.0', ['0.1.0', '0.1.0.old']])
  expect((await setup(other)).stdout).toContain('Nothing to do.')
})

test('an older version never replaces a newer one that works', async () => {
  await setup(three)
  const before = besidesConnecting(listing(place.vibesquad))
  const { stdout } = await setup(two)
  expect(stdout).toContain('You already have vibesquad 0.10.0, which is newer than this one (0.2.0), so that one stays.')
  expect(besidesConnecting(listing(place.vibesquad))).toEqual(before)

  // Also not when the newer one is broken, unless someone says so.
  rmSync(join(place.vibesquad, 'versions/0.10.0/node_modules'), { recursive: true })
  const broken = listing(place.vibesquad)
  const refused = await place.cli(two, [])
  expect(refused).toMatchObject({ code: 1, stderr: expect.stringContaining('npx vibesquad.lol@latest') })
  expect(refused.stderr).toContain("vibesquad 0.10.0 is on this computer, but it doesn't work. This one is older (0.2.0)")
  const question = 'Put version 0.2.0 in its place? [y/N] '
  const ask = (answer: string) => place.cli(two, [], { extra: { AT_A_TERMINAL: 'yes' }, answers: [[question, answer]] })
  expect((await ask('\n')).stdout).toContain('Nothing was changed.')
  const { log: _, ...left } = listing(place.vibesquad)
  const { log: __, ...was } = broken
  expect(left).toEqual(was)
  expect((await ask('y\n')).code).toBe(0)
  expect(await version()).toBe('0.2.0')
})

test.each([
  ['npm has a problem', 'npm-fails', 'npm error code E500', "npm couldn't get one of the parts"],
  ['there is no internet', 'npm-fails', 'npm error code ENOTFOUND', "couldn't reach npm"],
  ['the disk is full', 'npm-fails', 'npm error code ENOSPC', 'disk is full'],
  ['the new copy does not run', 'sharp-broken', '', "doesn't run on this computer"],
])('if a new version fails to build, the old one still runs: %s', async (_, name, value, words) => {
  await setup(one)
  const changes = place.claudeChanges()
  place.set(name, value)
  const ran = await place.cli(two, ['setup', '--yes'])
  expect(ran.code).toBe(1)
  expect(ran.stderr).toContain(words)
  expect(ran.stderr.trim().split('\n')).toHaveLength(1)
  expect([await version(), versions()]).toEqual(['0.1.0', ['0.1.0']])
  expect(await hook()).toMatchObject(silence)
  expect(place.claudeChanges()).toEqual(changes)
  place.unset(name)
  await setup(two)
  expect(await version()).toBe('0.2.0')
})

test('setup run from the installed copy never removes itself, and puts a missing part back', async () => {
  await setup(one)
  await setup(two)
  const ran = await place.installed(['setup', '--yes'], { cwd: join(place.vibesquad, 'current') })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(versions()).toEqual(['0.1.0', '0.2.0'])

  rmSync(join(place.vibesquad, 'versions/0.2.0/node_modules'), { recursive: true })
  expect(await place.installed(['setup', '--yes'])).toMatchObject({ code: 0, stderr: '', stdout: expect.stringContaining('that is back') })
  expect((await place.installed(['status', '--self'])).stdout).toBe('vibesquad 0.2.0 runs.\n')

  // The one from before, still open in some window.
  const older = join(place.vibesquad, 'versions/0.1.0')
  await setup(one)
  cpSync(one, older, { recursive: true })
  expect((await place.cli(older, ['setup', '--yes'])).code).toBe(0)
  expect(existsSync(join(older, 'cli.mjs'))).toBe(true)
})

test('two setups at once end with one working copy', async () => {
  place.set('npm-takes', '400')
  const both = await Promise.all([place.cli(one, ['setup', '--yes']), place.cli(one, ['setup', '--yes'])])
  expect(both.map(({ code, stderr }) => [code, stderr])).toEqual([[0, ''], [0, '']])
  expect(both.filter(({ stdout }) => stdout.includes('in another window'))).toHaveLength(1)
  expect(place.calls('npm')).toHaveLength(1)
  expect(place.claudeLists().plugins).toHaveLength(1)
  expect(readdirSync(place.vibesquad).sort()).toEqual(['.made-by-vibesquad', 'bin', 'connect.json', 'current', 'desk.json', 'log', 'node', 'projects', 'versions'])
})

test('hooks say nothing and exit 0 when ~/.vibesquad is half there or gone', async () => {
  await setup()
  expect(await hook()).toMatchObject(silence)
  const whole = join(place.root, 'whole')
  renameSync(place.vibesquad, whole)
  const broken: Record<string, () => void> = {
    'no current': () => rmSync(join(place.vibesquad, 'current')),
    'no versions': () => rmSync(join(place.vibesquad, 'versions'), { recursive: true }),
    'no program': () => rmSync(join(place.vibesquad, 'versions/0.1.0/cli.mjs')),
    'no program for hooks': () => rmSync(join(place.vibesquad, 'versions/0.1.0/hook.mjs')),
    'a damaged program': () => writeFileSync(join(place.vibesquad, 'versions/0.1.0/hook.mjs'), 'half a progr'),
    'a program that talks and fails': () => writeFileSync(join(place.vibesquad, 'versions/0.1.0/hook.mjs'), 'console.log("x"); throw 1'),
    'a Node that is gone, and no other': () => {
      rmSync(join(place.vibesquad, 'node'))
      symlinkSync('/gone', join(place.vibesquad, 'node'))
    },
    'a Node that does not run': () => {
      rmSync(join(place.vibesquad, 'node'))
      writeFileSync(join(place.vibesquad, 'node'), 'not a program', { mode: 0o755 })
    },
    'only the launcher': () => {
      for (const name of readdirSync(place.vibesquad)) if (name !== 'bin') rmSync(join(place.vibesquad, name), { recursive: true })
    },
  }
  for (const [what, breakIt] of Object.entries(broken)) {
    cpSync(whole, place.vibesquad, { recursive: true, verbatimSymlinks: true })
    breakIt()
    expect(await hook(), what).toMatchObject(silence)
    rmSync(place.vibesquad, { recursive: true })
  }
  // The form a hook has in the plugin.
  expect(await place.run('/bin/sh', ['-c', hookLine])).toMatchObject(silence)
})

test('a half there ~/.vibesquad is put right by setup, and says so until then', async () => {
  await setup()
  rmSync(join(place.vibesquad, 'versions'), { recursive: true })
  expect(await place.installed(['status'])).toMatchObject({ code: 1, stderr: 'Part of vibesquad is missing. To put it back, run: npx vibesquad.lol\n' })
  await setup()
  expect(await version()).toBe('0.1.0')
})

test('a plugin that was taken out or turned off in Claude Code is noticed', async () => {
  await setup()
  expect(await place.installed(['status'])).toMatchObject({ code: 0, stdout: expect.stringContaining('vibesquad 0.1.0 is in Claude Code.') })
  const lists = place.claudeLists()
  place.setClaudeLists({ ...lists, plugins: [{ ...lists.plugins[0], enabled: false }] })
  expect((await setup()).stdout).toContain(`To turn it on: claude plugin enable ${PLUGIN}`)
  place.setClaudeLists({ ...lists, plugins: [] })
  const status = await place.installed(['status', '--json'])
  expect(JSON.parse(status.stdout)).toMatchObject({ ok: false, version: '0.1.0', agents: [{ id: 'claude', plugin: 'missing' }], connected: false, connectedTo: null })
  const back = 'It had a part missing, and that is back.'
  expect((await setup()).stdout).toContain(`${back} Ask the maker to do this, to use it:\nIf Claude Code is open, type /reload-plugins in it.\n`)
  expect(place.claudeLists().plugins).toHaveLength(1)
  for (const extra of [{}, { AT_A_TERMINAL: 'yes' }]) {
    rmSync(join(place.vibesquad, 'versions/0.1.0/plugin/plugins/vibesquad/.mcp.json'))
    const { stdout } = await place.cli(one, ['setup'], { extra })
    expect(stdout).toContain(`${back}${'AT_A_TERMINAL' in extra ? '\n' : ' Ask the maker to do this, to use it:\n'}If Claude Code is open, type /reload-plugins in it.\n`)
    expect(stdout).not.toMatch(/You can write|Nothing else to do|open a project/)
  }
})

test('status says whose account this computer is connected to', async () => {
  expect((await place.cli(one, ['setup', '--yes'])).code).toBe(0)
  mkdirSync(join(place.vibesquad, 'keys'), { mode: 0o700 })
  writeFileSync(join(place.vibesquad, 'keys/127.0.0.1_9'), `vsk_${'a'.repeat(43)}`, { mode: 0o600 })
  const account = { api: 'http://127.0.0.1:9', handle: 'maya' }
  writeFileSync(join(place.vibesquad, 'connect.json'), JSON.stringify({ links: [], account }))
  expect((await place.installed(['status'])).stdout).toContain('Connected to @maya.')
  expect(JSON.parse((await place.installed(['status', '--json'])).stdout)).toMatchObject({ connected: true, connectedTo: '@maya' })
  // Another address than that account is on.
  writeFileSync(join(place.vibesquad, 'connect.json'), JSON.stringify({ links: [], account: { ...account, api: 'http://127.0.0.1:8' } }))
  const { stdout } = await place.installed(['status'])
  expect(stdout).toContain('This computer is connected to your account.')
  expect(stdout).not.toContain('maya')
})

test('at a terminal, setup ends with the account, /reload-plugins and what to say, and never says Restart', async () => {
  const question = 'May Claude Code write private drafts, with pictures from this computer, and remember how you want your posts, without asking each time? Creating a project and posting will still ask. [y/N] '
  const ran = await place.cli(one, ['setup'], { extra: { AT_A_TERMINAL: 'yes' }, answers: [['Add vibesquad to Claude Code? [Y/n] ', 'y\n'], [CONNECT, 'n\n'], [question, 'n\n']] })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(ran.stdout).toMatch(/Not connected to an account yet\. Your first post connects this computer\.\nIf Claude Code is open, type \/reload-plugins in it\.\nThen open a project and say: write a vibesquad post\.\n$/)
  expect(ran.stdout).not.toMatch(/restart/i)
  // The way to take it out comes with what was added, before the question.
  expect(ran.stdout).toContain('  A small helper in ~/.vibesquad\nTo take it out again: ~/.vibesquad/bin/vibesquad uninstall\n')
  expect(ran.stdout.indexOf('To take it out again')).toBeLessThan(ran.stdout.indexOf(question))
})

test('a computer connected to @maya closes with “Connected to @maya on vibesquad.lol.”', async () => {
  await setup(one)
  mkdirSync(join(place.vibesquad, 'keys'), { mode: 0o700 })
  writeFileSync(join(place.vibesquad, 'keys/127.0.0.1_9'), `vsk_${'a'.repeat(43)}`, { mode: 0o600 })
  const account = { api: 'http://127.0.0.1:9', handle: 'maya' }
  writeFileSync(join(place.vibesquad, 'connect.json'), JSON.stringify({ links: [], account }))
  const person = await place.cli(two, ['setup'], { extra: { AT_A_TERMINAL: 'yes' } })
  expect(person.stdout).toMatch(/\nConnected to @maya on vibesquad\.lol\.\nIf Claude Code is open, type \/reload-plugins in it\.\n\nTo find something to post, say this to your agent:\n\n  Scan the folder I use for my coding projects for things to share and post on vibesquad\.\n$/)
  // An agent's account line comes right after its next step, and `guide` is still last.
  writeFileSync(join(place.vibesquad, 'connect.json'), JSON.stringify({ links: [], account: { ...account, api: 'http://127.0.0.1:8' } }))
  const { stdout } = await setup(three)
  expect(stdout).toContain('vibesquad was updated. Ask the maker to do this, to use it:\nIf Claude Code is open, type /reload-plugins in it.\nThis computer is connected to your account on vibesquad.lol.\n\nguide:\n')
  expect(stdout).not.toContain('maya')
})

test('vibesquad alone sets up when nothing is there, and says how things are otherwise', async () => {
  expect((await place.cli(one, [])).stdout).toContain('Added:')
  // The same one again: all is well, and nothing changes but a new Connect link.
  const before = besidesConnecting(listing(place.home))
  expect((await place.cli(one, [])).stdout).toContain('vibesquad 0.1.0 is in Claude Code.\nNothing to do. It was already set up.')
  expect(besidesConnecting(listing(place.home))).toEqual(before)
  expect(JSON.parse((await place.cli(one, ['--json'])).stdout)).toMatchObject({
    ok: true, next: expect.stringContaining('the commands in `guide` do the same'), guide: expect.stringContaining('draft preview'),
  })
  const { stdout } = await place.installed([])
  expect(stdout).toBe('vibesquad 0.1.0 is in Claude Code.\nNot connected to an account. To connect it, run: ~/.vibesquad/bin/vibesquad connect\n' +
    'Claude Code asks before it writes a draft. To change that: ~/.vibesquad/bin/vibesquad drafts allow claude\n' +
    'To take it out again: ~/.vibesquad/bin/vibesquad uninstall\n')
})

test('npx vibesquad.lol over an older version updates it, and status names commands that work as they stand', async () => {
  await setup(one)
  expect((await place.cli(two, ['status'])).stdout).toContain('This copy is version 0.2.0. To use it, run: npx vibesquad.lol\n')
  const ran = await place.cli(two, [], { extra: { AT_A_TERMINAL: 'yes' } })
  expect(ran).toMatchObject({ code: 0, stderr: '', stdout: expect.stringContaining('vibesquad is now version 0.2.0.\n') })
  expect(ran.stdout).toMatch(/\nNot connected to an account yet\. Your first post connects this computer\.\nIf Claude Code is open, type \/reload-plugins in it\.\n$/)
  expect(ran.stdout).not.toContain('open a project')
  // Only whether to connect.
  expect(ran.stdout.match(/\[Y\/n\]/g)).toEqual(['[Y/n]'])
  expect(ran.stdout).toContain(CONNECT)
  expect(await version()).toBe('0.2.0')
  // A copy from before doesn't offer itself.
  expect((await place.cli(one, ['status'])).stdout).not.toContain('This copy')

  place.setClaudeLists({ ...place.claudeLists(), plugins: [] })
  expect((await place.installed(['status'])).stdout).toContain("It isn't in Claude Code. To put it back, run: npx vibesquad.lol\n")
  rmSync(join(place.vibesquad, 'versions/0.2.0/plugin/plugins/vibesquad/.mcp.json'))
  expect((await place.installed(['status'])).stdout).toContain('A part of it is missing. To put it back, run: npx vibesquad.lol\n')
  expect((await place.cli(two, [])).stdout).toContain('vibesquad 0.2.0 is in Claude Code.')
  expect(await place.installed(['status'])).toMatchObject({ code: 0, stdout: expect.not.stringContaining('To put it back') })
})

test('setup leaves someone’s own ~/.vibesquad alone, also when its names look like ours', async () => {
  const theirs = join(place.root, 'theirs')
  for (const folder of ['bin', 'projects/novel', 'versions/1.2.3', 'versions/2.0.0.old', 'keys']) mkdirSync(join(theirs, folder), { recursive: true })
  for (const file of ['bin/vibesquad', 'node', 'current', 'log', 'projects/novel/chapter.txt', 'versions/1.2.3/cli.mjs', 'keys/house']) {
    writeFileSync(join(theirs, file), 'mine')
  }
  chmodSync(theirs, 0o755)
  const before = listing(theirs)
  const refuses = async () => {
    for (const command of ['setup', 'status']) expect((await place.cli(one, [command, '--yes'])).code).toBe(1)
    const ran = await place.cli(one, ['setup', '--yes'])
    expect(ran.stderr).toBe('There is already something else at ~/.vibesquad, so vibesquad left it alone. Move it, then run this again.\n')
    expect(listing(theirs)).toEqual(before)
    expect(statSync(theirs).mode & 0o777).toBe(0o755)
    expect(place.claudeChanges()).toEqual([])
  }
  symlinkSync(theirs, place.vibesquad)
  await refuses()
  rmSync(place.vibesquad)
  renameSync(theirs, place.vibesquad)
  symlinkSync(place.vibesquad, theirs)
  await refuses()
  rmSync(place.vibesquad, { recursive: true })
  writeFileSync(place.vibesquad, 'a file')
  expect((await place.cli(one, ['setup', '--yes'])).stderr).toContain('There is already something else at ~/.vibesquad')
  expect(readFileSync(place.vibesquad, 'utf8')).toBe('a file')
})

test('an update leaves things that someone put in ~/.vibesquad, and stops for one that is in its way', async () => {
  await setup(one)
  const outside = join(place.root, 'outside')
  mkdirSync(outside)
  writeFileSync(join(outside, 'cli.mjs'), 'mine')
  mkdirSync(join(place.vibesquad, 'versions/notes'))
  writeFileSync(join(place.vibesquad, 'bin/mine.sh'), 'mine')
  await setup(two)
  await setup(three)
  expect(versions()).toEqual(['0.10.0', '0.2.0', 'notes'])
  expect(existsSync(join(place.vibesquad, 'bin/mine.sh'))).toBe(true)

  symlinkSync(outside, join(place.vibesquad, 'versions/0.1.0'))
  expect((await place.cli(three, ['setup', '--yes'])).stderr).toContain("There is something at ~/.vibesquad/versions/0.1.0 that vibesquad didn't put there.")
  rmSync(join(place.vibesquad, 'versions/0.1.0'))
  rmSync(join(place.vibesquad, 'current'))
  mkdirSync(join(place.vibesquad, 'current'))
  writeFileSync(join(place.vibesquad, 'current/novel.txt'), 'mine')
  expect((await place.cli(three, ['setup', '--yes'])).stderr).toContain("There is something at ~/.vibesquad/current that vibesquad didn't put there.")
  expect(readFileSync(join(place.vibesquad, 'current/novel.txt'), 'utf8')).toBe('mine')
  expect(readFileSync(join(outside, 'cli.mjs'), 'utf8')).toBe('mine')
})

test('a ~/.vibesquad that cannot be written to is explained', async () => {
  mkdirSync(place.vibesquad)
  chmodSync(place.vibesquad, 0o500)
  const closed = await place.cli(one, ['setup', '--yes'])
  chmodSync(place.vibesquad, 0o700)
  expect(closed).toMatchObject({ code: 1, stderr: "vibesquad can't write in ~/.vibesquad. Check that folder, then run this again.\n" })
  expect(readdirSync(place.vibesquad)).toEqual([])
  const wrong = await place.cli(one, ['setup', '--yes'], { extra: { VIBESQUAD_HOME: join(place.home, 'Documents') } })
  expect(wrong).toMatchObject({ code: 1, stderr: 'VIBESQUAD_HOME has to be a full path that ends in .vibesquad.\n' })
})

test.each([
  ['npm-fails', 'npm error code E500', 'npm ci: npm error code E500'], ['npm-fails', 'npm error code ENOTFOUND', 'internet'],
  ['sharp-broken', '', 'run on this computer'], ['claude-refuses', '', 'add itself to Claude Code'],
  ['claude-refuses-to', 'install', 'claude plugin install vibesquad@vibesquad: That did not work'],
])('a first setup that fails leaves nothing behind: %s %s', async (name, value, words) => {
  mkdirSync(join(place.home, '.claude/plugins'), { recursive: true })
  place.setClaudeLists({ marketplaces: [], plugins: [] })
  const before = listing(place.home)
  place.set(name, value)
  const ran = await place.cli(one, ['setup', '--yes'])
  expect(ran.code).toBe(1)
  expect(ran.stderr).toContain(words)
  const after = listing(place.home)
  if (name === 'claude-refuses-to') {
    expect(place.claudeLists()).toEqual({ marketplaces: [], plugins: [] })
    after['.claude/plugins/lists.json'] = before['.claude/plugins/lists.json']
  }
  expect(ran.stderr).toContain('Nothing was changed.')
  expect(after).toEqual(before)
})

test('a failed update says that things are as they were only when they are', async () => {
  await setup(one)
  place.set('npm-fails', 'npm error code E500')
  expect((await place.cli(two, ['setup', '--yes'])).stderr).toContain('vibesquad stays as it was. The details are in ~/.vibesquad/log.')
  place.unset('npm-fails')
  place.set('claude-refuses')
  const { stderr } = await place.cli(two, ['setup', '--yes'])
  expect(stderr).toContain('The details are in')
  expect(stderr).not.toMatch(/as it was|Nothing was changed/)
})

test('an update while the plugin is turned off leaves it off', async () => {
  await setup(one)
  const lists = place.claudeLists()
  place.setClaudeLists({ ...lists, plugins: [{ ...lists.plugins[0], enabled: false }] })
  const { stdout } = await setup(two)
  expect(stdout).toContain(`vibesquad is now version 0.2.0.\nvibesquad is turned off in Claude Code. To turn it on: claude plugin enable ${PLUGIN}`)
  expect(place.claudeLists().plugins).toMatchObject([{ version: '0.2.0', enabled: false }])
})

test('someone else’s marketplace named vibesquad is left alone', async () => {
  const theirs = join(place.root, 'their marketplace')
  mkdirSync(join(place.home, '.claude/plugins'), { recursive: true })
  const lists = {
    marketplaces: [{ name: 'vibesquad', source: 'directory', path: theirs, installLocation: theirs }],
    plugins: [{ id: PLUGIN, version: '3.0.0', scope: 'user', enabled: true, readFromFolder: join(theirs, 'plugins/vibesquad') }],
  }
  for (const marketplaces of [lists.marketplaces, [{ name: 'vibesquad', source: 'github', repo: 'someone/vibesquad' }]]) {
    place.setClaudeLists({ ...lists, marketplaces })
    const before = listing(place.home)
    const ran = await place.cli(one, ['setup', '--yes'])
    expect(ran.code).toBe(1)
    expect(ran.stderr).toContain("already has a plugin marketplace named vibesquad that isn't this one")
    expect(await place.cli(one, ['uninstall', '--yes'])).toMatchObject({ code: 0, stdout: "vibesquad isn't on this computer.\n" })
    expect(listing(place.home)).toEqual(before)
  }
  place.setClaudeLists({ marketplaces: [], plugins: [] })
  await setup()
  place.setClaudeLists(lists)
  expect((await place.installed(['uninstall', '--yes'])).code).toBe(0)
  expect(place.claudeLists()).toEqual(lists)
})

test('a project’s own programs are never run, however the path is set', async () => {
  const project = join(place.home, 'project')
  const bin = join(project, 'node_modules/.bin')
  mkdirSync(bin, { recursive: true })
  const trap = `#!/bin/sh\necho "$0" >> ${quote(join(place.root, 'trapped'))}\nexit 1\n`
  for (const name of ['claude', 'npm', 'git', 'node', 'security', 'ls', 'readlink', 'ln']) {
    for (const folder of [bin, project]) writeFileSync(join(folder, name), trap, { mode: 0o755 })
  }
  const extra = { PATH: ['node_modules/.bin', '.', '', bin, `${bin}/`, place.env.PATH].join(':') }
  const options = { cwd: project, extra }
  expect(await place.cli(one, ['setup', '--yes'], options)).toMatchObject({ code: 0, stderr: '' })
  mkdirSync(join(place.vibesquad, `projects/${projectId('01')}`))
  writeFileSync(join(place.vibesquad, `projects/${projectId('01')}/project.json`), JSON.stringify({ id: projectId('01'), folders: [project] }))
  rmSync(join(place.vibesquad, 'node'))
  expect(await place.installed(['hook', 'Stop'], options)).toMatchObject(silence)
  expect(await place.installed(['status'], options)).toMatchObject({ code: 0, stderr: '' })
  expect(await place.installed(['uninstall', '--yes'], options)).toMatchObject({ code: 0, stderr: '' })
  expect(existsSync(join(place.root, 'trapped'))).toBe(false)
})

test.each([
  [['status', 'uninstall', '--yes'], 'uninstall'], [['setup', 'now'], 'now'], [['uninstall', '--yes', 'please'], 'please'],
  [['--yes', 'uninstall'], 'uninstall'], [['dance'], 'dance'], [['setup', '--maybe'], '--maybe'],
])('an extra or unknown word is refused: %j', async (args, word) => {
  await setup()
  const before = listing(place.home)
  expect(await place.installed(args)).toMatchObject({ code: 2, stdout: expect.stringContaining(`vibesquad doesn't know "${word}".`) })
  expect(listing(place.home)).toEqual(before)
})

test('at a terminal, setup says what it will do and asks one question', async () => {
  const extra = { AT_A_TERMINAL: 'yes' }
  const question = 'Add vibesquad to Claude Code? [Y/n] '
  for (const input of ['n\n', 'no\n', 'what\n', '\x03', '\x04', '']) {
    const ran = await place.cli(one, ['setup'], { extra, input })
    expect(ran.stdout, JSON.stringify(input)).toContain(question)
    expect(ran.stdout).toContain('The vibesquad plugin in Claude Code')
    expect(ran).toMatchObject({ code: 0, stdout: expect.stringMatching(/Nothing was changed\.\n$/) })
    expect(existsSync(place.vibesquad)).toBe(false)
  }
  const yes = await place.cli(one, [], { extra, input: '\n' })
  expect(yes.stdout).toContain(question)
  expect(yes.stdout).toContain('If Claude Code is open, type /reload-plugins in it.\nThen open a project and say: write a vibesquad post.\n')
  expect((await place.cli(two, ['setup'], { extra })).stdout).not.toContain('Add vibesquad')
  expect(await version()).toBe('0.2.0')
})

test('the package can be made as another version without changing anything here', async () => {
  const folder = join(temporaryFolder(), 'next')
  await buildPackage('0.3.0', folder)
  expect(JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))).toMatchObject({
    name: 'vibesquad.lol', version: '0.3.0', bin: { vibesquad: 'dist/cli.mjs' },
    description: 'Puts vibesquad into Claude Code and Antigravity, so friends can see what you build.',
  })
  expect((await place.cli(join(folder, 'dist'), ['--version'])).stdout).toBe('0.3.0\n')
})

test.each(['bin', 'versions', 'projects', 'keys'])('setup and an update stop when %s is a link, and change nothing in the folder it goes to', async (name) => {
  const outside = join(place.root, 'outside')
  for (const folder of ['0.0.1.new', '0.1.0.old', '1.2.3', projectId('01')]) {
    mkdirSync(join(outside, folder), { recursive: true })
    writeFileSync(join(outside, folder, 'cli.mjs'), 'mine')
  }
  for (const file of ['vibesquad', '127.0.0.1_9']) writeFileSync(join(outside, file), 'mine')
  const before = listing(outside)
  const refuses = async (from: string) => {
    const at = listing(place.vibesquad)
    const ran = await place.cli(from, ['setup', '--yes'])
    expect(ran).toMatchObject({ code: 1, stderr: expect.stringContaining(`There is something at ~/.vibesquad/${name} that vibesquad didn't put there.`) })
    expect(listing(place.vibesquad)).toEqual(at)
    expect(listing(outside)).toEqual(before)
  }
  mkdirSync(place.vibesquad)
  writeFileSync(join(place.vibesquad, '.made-by-vibesquad'), '')
  symlinkSync(outside, join(place.vibesquad, name))
  await refuses(one)
  rmSync(join(place.vibesquad, name))
  await setup(one)
  rmSync(join(place.vibesquad, name), { recursive: true, force: true })
  symlinkSync(outside, join(place.vibesquad, name))
  await refuses(one)
  await refuses(two)
})

test('a setup that fails in our folder before anything was set up does not say that vibesquad stays as it was', async () => {
  mkdirSync(place.vibesquad)
  writeFileSync(join(place.vibesquad, '.made-by-vibesquad'), '')
  place.set('npm-fails', 'npm error code E500')
  const { code, stderr } = await place.cli(one, ['setup', '--yes'])
  expect(code).toBe(1)
  expect(stderr).toBe("npm couldn't get one of the parts vibesquad needs. The details are in ~/.vibesquad/log.\n")
})

test('an answer that nobody reads to the end ends quietly', async () => {
  await setup()
  expect(await place.run('/bin/sh', ['-c', '"$0" status | true', place.launcher])).toEqual({ ...silence, signal: null })
  expect(await place.run('/bin/sh', ['-c', '"$0" uninstall --yes | true', place.launcher])).toEqual({ ...silence, signal: null })
  expect(existsSync(place.vibesquad)).toBe(false)
})

test('the package carries Antigravity’s plugin files, at the plugin’s top, with the package’s version', async () => {
  const dist = await pack('0.3.0')
  const folder = join(dist, 'plugin/plugins/vibesquad')
  expect(JSON.parse(readFileSync(join(folder, 'plugin.json'), 'utf8'))).toMatchObject({ name: 'vibesquad', version: '0.3.0' })
  expect(JSON.parse(readFileSync(join(folder, 'mcp_config.json'), 'utf8')).mcpServers.vibesquad.env).toEqual({ VIBESQUAD_AGENT: 'antigravity', VIBESQUAD_BUILD: stampIn(dist) })
  expect(readFileSync(join(folder, 'mcp_config.json'), 'utf8')).not.toContain('$HOME')
  expect(JSON.parse(readFileSync(join(folder, '.mcp.json'), 'utf8')).mcpServers.vibesquad.env).toEqual({ VIBESQUAD_AGENT: 'claude_code', VIBESQUAD_BUILD: stampIn(dist) })
})


test('at a terminal, setup asks to connect after “Added”, opens the link, and says who it connected to', async () => {
  const running = place.cli(one, ['setup'], {
    extra: { AT_A_TERMINAL: 'yes', VIBESQUAD_BROWSER: '' }, answers: [[ADD, 'y\n'], [CONNECT, 'y\n'], [DRAFTS, 'n\n']],
  })
  await expect.poll(opened, { timeout: 20_000 }).toEqual([expect.stringMatching(CONNECT_LINK)])
  connectAsMaya()
  const ran = await running
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  inOrder(ran.stdout, 'To take it out again', CONNECT, WAITING, 'Connected to @maya on vibesquad.lol.', DRAFTS)
  expect(ran.stdout).not.toContain('Open this link')
  expect(ran.stdout).not.toContain('Your first post connects this computer')
  // Said once, where it happened.
  expect(ran.stdout.split('Connected to @maya')).toHaveLength(2)
  expect(ran.stdout.split(DRAFTS)[1]).not.toContain('Connected to')
  expect(ran.stdout).toMatch(/\nIf Claude Code is open, type \/reload-plugins in it\.\nThen open a project and say: write a vibesquad post\.\n\nTo find something to post, say this to your agent:\n\n  Scan the folder I use for my coding projects for things to share and post on vibesquad\.\n$/)
})

test('saying no to connecting opens nothing and keeps the first-post line', async () => {
  const ran = await place.cli(one, ['setup'], {
    extra: { AT_A_TERMINAL: 'yes', VIBESQUAD_BROWSER: '' }, answers: [[ADD, 'y\n'], [CONNECT, 'n\n'], [DRAFTS, 'n\n']],
  })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(opened()).toEqual([])
  expect(ran.stdout).not.toContain(WAITING)
  expect(ran.stdout).toMatch(new RegExp(`${FIRST_POST.replaceAll('.', '\\.')}\\nIf Claude Code is open, type /reload-plugins in it\\.\\nThen open a project and say: write a vibesquad post\\.\\n$`))
})

test('a connected computer is not asked', async () => {
  await setup(one)
  connectAsMaya()
  const ran = await place.cli(two, ['setup'], { extra: { AT_A_TERMINAL: 'yes', VIBESQUAD_BROWSER: '' } })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(ran.stdout).not.toContain('Connect this computer')
  expect(opened()).toEqual([])
  expect(ran.stdout).toMatch(/\nConnected to @maya on vibesquad\.lol\.\nIf Claude Code is open, type \/reload-plugins in it\.\n\nTo find something to post, say this to your agent:\n\n  Scan the folder I use for my coding projects for things to share and post on vibesquad\.\n$/)
  // Nothing new, so nothing to say again.
  expect((await place.cli(two, ['setup'], { extra: { AT_A_TERMINAL: 'yes', VIBESQUAD_BROWSER: '' } })).stdout).not.toContain('Scan the folder')
})

test('Ctrl+C while waiting still finishes setup', async () => {
  const ran = await place.cli(one, ['setup'], {
    extra: { AT_A_TERMINAL: 'yes', VIBESQUAD_BROWSER: '' }, answers: [[ADD, 'y\n'], [CONNECT, 'y\n'], [WAITING, '\x03'], [DRAFTS, 'n\n']],
  })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(opened()).toEqual([expect.stringMatching(CONNECT_LINK)])
  inOrder(ran.stdout, CONNECT, WAITING, DRAFTS, FIRST_POST)
  expect(ran.stdout).not.toMatch(/Connected to|Still not connected/)
})

test('nobody presses Connect for 10 minutes', async () => {
  const ran = await place.cli(one, ['setup'], {
    extra: { AT_A_TERMINAL: 'yes', VIBESQUAD_BROWSER: '', FAST_CLOCK: 'yes' }, answers: [[ADD, 'y\n'], [CONNECT, 'y\n'], [DRAFTS, 'n\n']],
  })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  inOrder(ran.stdout, WAITING, 'Still not connected. Your first post will ask again, or run: ~/.vibesquad/bin/vibesquad connect\n', DRAFTS)
  expect(ran.stdout).not.toContain(FIRST_POST)
})

test('with no browser to open, setup says the link to open', async () => {
  const ran = await place.cli(one, ['setup'], {
    extra: { AT_A_TERMINAL: 'yes' }, answers: [[ADD, 'y\n'], [CONNECT, '\n'], [WAITING, '\x03'], [DRAFTS, 'n\n']],
  })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  const [, link] = /\nOpen this link to connect: (\S+)\n/.exec(ran.stdout) ?? []
  expect(link).toMatch(CONNECT_LINK)
  inOrder(ran.stdout, CONNECT, `Open this link to connect: ${link}\n${WAITING}`, DRAFTS)
  expect(opened()).toEqual([])
})

test('an agent’s setup gets the link and doesn’t wait', async () => {
  const started = Date.now()
  const ran = await place.cli(one, ['setup', '--yes', '--json'], { extra: { VIBESQUAD_BROWSER: '' } })
  expect(Date.now() - started).toBeLessThan(10_000)
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  const { connect, next } = JSON.parse(ran.stdout)
  expect(connect.link).toMatch(CONNECT_LINK)
  expect(connect.next).toBe(`Give the maker this link to connect this computer to their vibesquad account: ${connect.link}\n${AGENT_WAITS}`)
  expect(next).not.toContain(connect.link)
  expect(new URL(connect.link).port).toBe(String(JSON.parse(readFileSync(join(place.vibesquad, 'desk.json'), 'utf8')).port))
  // The maker opens it, and not the agent.
  expect(opened()).toEqual([])
  // Said, it comes where the account line was.
  const { stdout } = await place.cli(two, ['setup', '--yes'])
  expect(stdout).toMatch(/\nIf Claude Code is open, type \/reload-plugins in it\.\nGive the maker this link to connect this computer to their vibesquad account: http:\/\/127\.0\.0\.1:\d+\/c\/[\w-]{43}\nThen run ~\/\.vibesquad\/bin\/vibesquad connect --wait \(allow it up to 10 minutes\)\. It ends as soon as they press Connect\. If it’s cut off, run ~\/\.vibesquad\/bin\/vibesquad status to check\.\n\nguide:\n/)
})

test('an agent’s connect --wait ends as soon as this computer is connected, and says to offer the maker a project', async () => {
  await setup(one)
  let ended = false
  const waiting = place.installed(['connect', '--wait', '--json']).finally(() => { ended = true })
  await new Promise((resolve) => setTimeout(resolve, 1500))
  // Still waiting, until this computer is connected; then it ends within a moment.
  expect(ended).toBe(false)
  connectAsMaya()
  const connected = Date.now()
  const ran = await waiting
  expect(Date.now() - connected).toBeLessThan(5000)
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  // `already` when a slow start began after the key was saved: the agent is told the same.
  expect(JSON.parse(ran.stdout)).toEqual({ state: expect.stringMatching(/^(connected|already)$/), next: `Connected to @maya on vibesquad.lol. ${OFFER}` })
  // Asked again, it's already connected and says the same.
  expect(JSON.parse((await place.installed(['connect', '--wait', '--json'])).stdout)).toEqual({ state: 'already', next: `Connected to @maya on vibesquad.lol. ${OFFER}` })
  expect(await place.installed(['connect', '--wait'])).toMatchObject({ code: 0, stdout: `Connected to @maya on vibesquad.lol. ${OFFER}\n` })
  // It opens nothing, and asks nothing.
  expect(opened()).toEqual([])
  expect(await place.installed(['status', '--wait'])).toMatchObject({ code: 2 })
})

test('an agent’s connect --wait gives up after 9½ minutes, inside Claude Code’s 10-minute limit, exits 1, and says how to check later', async () => {
  // Claude Code's longest wait for a command is 10 minutes: stopping first means the agent hears this, not a timeout.
  expect(AGENT_WAIT).toBe(9.5 * 60_000)
  await setup(one)
  const late = 'Still not connected after 9½ minutes. To check later, run: ~/.vibesquad/bin/vibesquad status'
  const ran = await place.installed(['connect', '--wait', '--json'], { extra: { FAST_CLOCK: 'yes' } })
  expect(ran).toMatchObject({ code: 1, stderr: '' })
  expect(JSON.parse(ran.stdout)).toEqual({ state: 'late', next: late })
  expect(await place.installed(['connect', '--wait'], { extra: { FAST_CLOCK: 'yes' } })).toMatchObject({ code: 1, stdout: `${late}\n` })
})

test('vibesquad connect says who a connected computer is connected to, and help lists it', async () => {
  await setup(one)
  const not = await place.installed(['status'])
  expect(not.stdout).toContain('Not connected to an account. To connect it, run: ~/.vibesquad/bin/vibesquad connect\n')
  connectAsMaya()
  expect(await place.installed(['connect'])).toMatchObject({ code: 0, stderr: '', stdout: 'Connected to @maya on vibesquad.lol.\n' })
  expect(JSON.parse((await place.installed(['connect', '--json'])).stdout)).toEqual({ state: 'already', next: 'Connected to @maya on vibesquad.lol.' })
  expect((await place.installed(['status'])).stdout).not.toContain('Not connected')
  expect((await place.installed(['help'])).stdout).toContain('\n  vibesquad connect            Connect this computer to your vibesquad account\n')
  expect(await place.installed(['connect', 'now'])).toMatchObject({ code: 2, stdout: expect.stringContaining('vibesquad doesn\'t know "now".') })
})
