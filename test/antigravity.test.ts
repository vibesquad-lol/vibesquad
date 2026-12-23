import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { AGENTS, agent, together } from '../src/agents.ts'
import { antigravity } from '../src/antigravity.ts'
import { claudeCode } from '../src/claude.ts'
import { checkStandIns, listing, liveIn, makeHome, pack, removeTemporaryFolders, runningIn, temporaryFolder, type Home } from './home.ts'

let packed: string
let newer: string
let place: Home
vi.setConfig({ testTimeout: 30_000 })
beforeAll(async () => { [packed, newer] = await Promise.all([pack(), pack('0.2.0')]) })
beforeEach(() => { place = makeHome() })
afterEach(() => {
  vi.unstubAllEnvs()
  // The desk that an agent's setup started, to open its Connect link.
  for (const pid of runningIn(place.root)) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // It ended by itself.
    }
  }
})
afterAll(removeTemporaryFolders)

/** Sets up the packed copy in Claude Code only, as `npx vibesquad.lol` does, then runs the helper's code in this process, in that home. */
const setUp = async () => {
  const ran = await place.cli(packed, ['setup', 'claude', '--yes'])
  expect(ran, ran.stderr + place.log()).toMatchObject({ code: 0 })
  liveIn(place, vi.stubEnv)
}
const ours = () => join(place.vibesquad, 'current/plugin/plugins/vibesquad')
const installed = () => join(place.agyHome, 'config/plugins/vibesquad')
const agy = (...args: string[]) => place.run(join(place.bin, 'agy'), ['plugin', ...args])
const SOMEONE_ELSES = "Antigravity already has a plugin named vibesquad that isn't this one. If you don't need it, run this and then try " +
  'again: agy plugin uninstall vibesquad'
const LEFT = 'The plugin in Antigravity. To remove it, run: agy plugin uninstall vibesquad'
const copyLeft = (path: string) => `Antigravity’s copy of vibesquad’s tools, in ~/.gemini/antigravity-cli/${path}. Nothing uses it any more.`

test('a test that would run the real agy, or use a real Antigravity folder, stops instead', () => {
  const real = temporaryFolder()
  writeFileSync(join(real, 'agy'), '', { mode: 0o755 })
  expect(() => checkStandIns({ ...place.env, PATH: `${real}:${place.bin}` }, place.root)).toThrow('the real agy')
  for (const name of ['GEMINI_CLI_HOME', 'GEMINI_CONFIG_DIR', 'ANTIGRAVITY_HOME']) {
    expect(() => checkStandIns({ ...place.env, [name]: '/somewhere/else/.gemini' }, place.root)).toThrow(name)
    expect(() => checkStandIns({ ...place.env, [name]: join(place.home, '.gemini') }, place.root)).not.toThrow()
  }
})

test('adds our plugin to Antigravity, and a second time changes nothing', async () => {
  await setUp()
  expect(antigravity.state()).toBe('missing')
  expect(() => antigravity.check()).not.toThrow()
  expect(antigravity.add('0.1.0')).toEqual({ changed: true, off: false })
  expect(place.agyChanges()).toEqual([`install ${ours()}`])
  expect(place.agyPlugins()).toMatchObject([
    { name: 'vibesquad', enabled: true, version: '0.1.0', source: 'antigravity', path: installed(), mcpServers: ['vibesquad'], hooks: ['PostToolUse', 'PreInvocation', 'Stop'] },
  ])
  expect(antigravity.state()).toBe('on')
  expect(antigravity.add('0.1.0')).toEqual({ changed: false, off: false })
  expect(place.agyChanges()).toHaveLength(1)
})

test('an update installs again over the copy, and one turned off stays off', async () => {
  await setUp()
  antigravity.add('0.1.0')
  await agy('disable', 'vibesquad')
  const manifest = join(installed(), 'plugin.json')
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, 'utf8')), version: '0.0.9' }))
  expect(antigravity.state()).toBe('off')
  expect(antigravity.add('0.1.0')).toEqual({ changed: true, off: true })
  expect(place.agyChanges()).toEqual([`install ${ours()}`, 'disable vibesquad', `install ${ours()}`])
  expect(place.agyPlugins()).toMatchObject([{ name: 'vibesquad', enabled: false, version: '0.1.0' }])
  expect(antigravity.state()).toBe('off')
})

test('a copy that agy plugin import claude made is replaced by ours, and said so', async () => {
  await setUp()
  // What `agy plugin import claude` makes of Claude Code's copy: the same folder, without Antigravity's own files.
  cpSync(join(packed, 'plugin/plugins/vibesquad'), installed(), { recursive: true })
  for (const name of ['plugin.json', 'hooks.json', 'mcp_config.json']) rmSync(join(installed(), name))
  place.set('agy-imported', 'vibesquad')
  expect(antigravity.state()).toBe('imported')
  expect(() => antigravity.check()).not.toThrow()
  // Its version is ours, and it still has to go: its tools don't start in Antigravity.
  expect(antigravity.add('0.1.0')).toEqual({ changed: true, off: false })
  expect(place.agyChanges()).toEqual([`install ${ours()}`])
  expect(antigravity.state()).toBe('on')
  expect(existsSync(join(installed(), 'mcp_config.json'))).toBe(true)
})

test('someone else’s plugin named vibesquad is left alone, and the words say how to remove it', async () => {
  await setUp()
  mkdirSync(join(installed(), '.claude-plugin'), { recursive: true })
  writeFileSync(join(installed(), 'plugin.json'), JSON.stringify({ name: 'vibesquad', version: '3.0.0', homepage: 'https://example.com' }))
  let before = listing(place.agyHome)
  expect(() => antigravity.check()).toThrow(SOMEONE_ELSES)
  expect(() => antigravity.add('0.1.0')).toThrow(SOMEONE_ELSES)
  expect(listing(place.agyHome)).toEqual(before)
  // One that was imported from Claude Code is read from Claude Code's file.
  rmSync(join(installed(), 'plugin.json'))
  writeFileSync(join(installed(), '.claude-plugin/plugin.json'), JSON.stringify({ name: 'vibesquad', version: '3.0.0' }))
  place.set('agy-imported', 'vibesquad')
  // Their tools would be in the same folder as ours.
  mkdirSync(join(place.agyHome, 'antigravity-cli/mcp/vibesquad_vibesquad'), { recursive: true })
  before = listing(place.agyHome)
  expect(() => antigravity.add('0.1.0')).toThrow(SOMEONE_ELSES)
  expect(antigravity.remove()).toEqual([])
  expect(listing(place.agyHome)).toEqual(before)
  expect(place.agyChanges()).toEqual([])
})

test('an install that fails says to update Antigravity', async () => {
  await setUp()
  place.set('agy-refuses')
  expect(() => antigravity.add('0.1.0')).toThrow("vibesquad couldn't add itself to Antigravity. Update it with agy update, then run this again.")
})

test('remove takes the plugin out and deletes plugin_data/vibesquad and mcp/vibesquad_vibesquad, and nothing else in ~/.gemini', async () => {
  await setUp()
  // What the maker and agy keep there.
  const cli = join(place.agyHome, 'antigravity-cli')
  for (const folder of ['plugin_data/cmux', 'mcp/cmux_cmux', 'mcp/vibesquad_vibesquad_too', 'plugin_data/vibesquad2']) {
    mkdirSync(join(cli, folder), { recursive: true })
    writeFileSync(join(cli, folder, 'keep.json'), '{}')
  }
  writeFileSync(join(cli, 'settings.json'), '{"permissions":{"allow":[]}}')
  mkdirSync(join(place.agyHome, 'config/plugins/cmux'), { recursive: true })
  writeFileSync(join(place.agyHome, 'config/plugins/cmux/plugin.json'), '{"name":"cmux"}')
  const before = listing(place.agyHome)
  antigravity.add('0.1.0')
  // What agy makes once it has used the plugin.
  for (const folder of ['plugin_data/vibesquad', 'mcp/vibesquad_vibesquad/tools']) {
    mkdirSync(join(cli, folder), { recursive: true })
    writeFileSync(join(cli, folder, 'get_status.json'), '{}')
  }
  expect(antigravity.remove()).toEqual([])
  expect(place.agyChanges()).toEqual([`install ${ours()}`, 'uninstall vibesquad'])
  expect(listing(place.agyHome)).toEqual(before)
  expect(antigravity.state()).toBe('missing')
  // A second time there is nothing to do.
  expect(antigravity.remove()).toEqual([])
  expect(place.agyChanges()).toHaveLength(2)
})

test('remove follows no link: a link at mcp/vibesquad_vibesquad is taken out, and what it points to stays', async () => {
  await setUp()
  antigravity.add('0.1.0')
  const elsewhere = join(place.root, 'elsewhere')
  for (const folder of ['tools', 'data/vibesquad']) {
    mkdirSync(join(elsewhere, folder), { recursive: true })
    writeFileSync(join(elsewhere, folder, 'keep.json'), '{}')
  }
  const cli = join(place.agyHome, 'antigravity-cli')
  mkdirSync(join(cli, 'mcp'), { recursive: true })
  symlinkSync(join(elsewhere, 'tools'), join(cli, 'mcp/vibesquad_vibesquad'))
  // A folder on the way that is a link: what is in it isn't in ~/.gemini.
  symlinkSync(join(elsewhere, 'data'), join(cli, 'plugin_data'))
  const there = listing(elsewhere)
  expect(antigravity.remove()).toEqual([copyLeft('plugin_data/vibesquad')])
  expect(existsSync(join(cli, 'mcp/vibesquad_vibesquad'))).toBe(false)
  expect(listing(elsewhere)).toEqual(there)
})

test('what agy refuses to remove gets a line, and the copies still go', async () => {
  await setUp()
  antigravity.add('0.1.0')
  const copy = join(place.agyHome, 'antigravity-cli/mcp/vibesquad_vibesquad')
  mkdirSync(copy, { recursive: true })
  place.set('agy-refuses')
  expect(antigravity.remove()).toEqual([LEFT])
  expect(existsSync(copy)).toBe(false)
  place.unset('agy-refuses')
  place.set('agy-lists-nothing')
  expect(antigravity.remove()).toEqual([LEFT])
})

test('when agy can’t list its plugins, what is on disk says whether ours is there', async () => {
  await setUp()
  const cli = join(place.agyHome, 'antigravity-cli')
  const copies = ['plugin_data/vibesquad', 'mcp/vibesquad_vibesquad'].map((folder) => join(cli, folder))
  for (const copy of copies) mkdirSync(copy, { recursive: true })
  place.set('agy-lists-nothing')
  // Nothing of ours: the copies aren't known to be ours, and there is nothing to take out.
  expect(antigravity.state()).toBe('missing')
  expect(antigravity.remove()).toEqual([])
  expect(copies.filter(existsSync)).toEqual(copies)
  // Someone else's plugin of that name.
  mkdirSync(installed(), { recursive: true })
  writeFileSync(join(installed(), 'plugin.json'), JSON.stringify({ name: 'vibesquad', homepage: 'https://example.com' }))
  expect(antigravity.state()).toBe('missing')
  expect(antigravity.remove()).toEqual([])
  expect(copies.filter(existsSync)).toEqual(copies)
  // One that can't be read.
  writeFileSync(join(installed(), 'plugin.json'), '{')
  expect(antigravity.state()).toBe('unknown')
  // Ours.
  rmSync(installed(), { recursive: true })
  place.unset('agy-lists-nothing')
  antigravity.add('0.1.0')
  place.set('agy-lists-nothing')
  expect(antigravity.state()).toBe('on')
  expect(antigravity.remove()).toEqual([LEFT])
  expect(copies.filter(existsSync)).toEqual([])
})

test('an agy that answers nothing, or is a stand-in that exits 127, is not found', async () => {
  liveIn(place, vi.stubEnv)
  expect(antigravity.works()).toBe(true)
  place.set('agy-broken')
  expect(antigravity.works()).toBe(false)
  expect(antigravity.state()).toBe('missing')
  place.unset('agy-broken')
  place.set('agy-lists-nothing')
  expect(antigravity.state()).toBe('missing')
  writeFileSync(join(place.bin, 'agy'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  expect(antigravity.works()).toBe(false)
  rmSync(join(place.bin, 'agy'))
  expect(antigravity.works()).toBe(false)
})

test('claudeCode as an AgentPlugin behaves as claude.ts did: the existing install tests pass unchanged', async () => {
  expect(AGENTS).toEqual([claudeCode, antigravity])
  expect(agent('claude')).toBe(claudeCode)
  expect(agent('antigravity')).toBe(antigravity)
  expect([together([claudeCode]), together([antigravity]), together(AGENTS)]).toEqual(['Claude Code', 'Antigravity', 'Claude Code and Antigravity'])
  expect(claudeCode).toMatchObject({ id: 'claude', name: 'Claude Code', turnOn: 'claude plugin enable vibesquad@vibesquad' })
  expect(antigravity).toMatchObject({ id: 'antigravity', name: 'Antigravity', turnOn: 'agy plugin enable vibesquad' })
  await setUp()
  expect(claudeCode.works()).toBe(true)
  expect(claudeCode.state()).toBe('on')
  expect(() => claudeCode.check()).not.toThrow()
  expect(claudeCode.add('0.1.0')).toEqual({ changed: false, off: false })
  expect(claudeCode.remove()).toEqual([])
  expect(claudeCode.state()).toBe('missing')
  expect(place.agyChanges()).toEqual([])
})

const terminal = { AT_A_TERMINAL: 'yes' }
const ASK_CLAUDE = 'Add vibesquad to Claude Code? [Y/n] '
const ASK_AGY = 'Add vibesquad to Antigravity? [Y/n] '
const DRAFTS_CLAUDE = 'May Claude Code write private drafts, with pictures from this computer, and remember how you want your posts, without asking each time? Creating a project and posting will still ask. [y/N] '
const HELPER = 'A small helper in ~/.vibesquad'
const IN_CLAUDE = 'The vibesquad plugin in Claude Code'
const IN_AGY = 'The vibesquad plugin in Antigravity'
const RELOAD_CLAUDE = 'If Claude Code is open, type /reload-plugins in it.'
const RELOAD_AGY = 'If Antigravity is open, quit it and start it again.'
const WHAT_TO_SAY = 'Then open a project and say: write a vibesquad post.'
const CONNECT = 'Connect this computer to your vibesquad account? [Y/n] '
const json = async (args: string[]) => {
  const ran = await place.cli(packed, [...args, '--json'])
  expect(ran.stderr, place.log()).toBe('')
  return JSON.parse(ran.stdout)
}
const statusOf = async () => {
  const [said, { next: _, drafts: __, ...reply }] = [(await place.installed(['status'])).stdout, JSON.parse((await place.installed(['status', '--json'])).stdout)]
  return { said, reply }
}

test('with only Antigravity, setup adds it there, never runs claude, and no line says Claude Code', async () => {
  place.set('claude-broken')
  const ran = await place.cli(packed, [], { extra: terminal, answers: [[ASK_AGY, '\n']] })
  expect(ran, ran.stderr + place.log()).toMatchObject({ code: 0, stderr: '' })
  expect(ran.stdout).toContain(`vibesquad helps your coding agent write short posts for your friends about what you build.\n\nThis adds:\n  ${IN_AGY}\n  ${HELPER}\n`)
  expect(ran.stdout).toContain(`vibesquad is in Antigravity.\n\nAdded:\n  ${IN_AGY}\n  ${HELPER}\n`)
  expect(ran.stdout).toContain(`${RELOAD_AGY}\n${WHAT_TO_SAY}\n`)
  expect(ran.stdout).not.toContain('Claude Code')
  expect(place.agyChanges()).toEqual([`install ${ours()}`])
  expect(place.agyPlugins()).toMatchObject([{ name: 'vibesquad', enabled: true, version: '0.1.0' }])
  const again = await place.cli(packed, ['setup', '--yes'])
  expect(again.stdout).toContain('vibesquad 0.1.0 is in Antigravity.\nNothing to do.')
  expect(again.stdout).not.toContain('Claude Code')
  expect((await place.installed(['status'])).stdout).not.toContain('Claude Code')
  expect(await json(['setup'])).toMatchObject({ ok: true, installed: [IN_AGY, HELPER], needs: [] })
  expect(place.calls('claude').map(({ args }) => args.join(' ')).filter((line) => line !== '--version')).toEqual([])
})

test('with both, a person is asked about each, and a no to one leaves that one alone', async () => {
  const noes = await place.cli(packed, [], { extra: terminal, answers: [[ASK_CLAUDE, 'n\n'], [ASK_AGY, 'n\n']] })
  expect(noes.stdout).toMatch(new RegExp(`^${`vibesquad helps your coding agent write short posts for your friends about what you build.

This adds a small helper in ~/.vibesquad, and the vibesquad plugin to the agents you pick.
Nothing else on this computer changes, and you can take it out any time.

`.replace(/[.,~]/g, '\\$&')}`))
  // What the terminal shows of the answers comes between them.
  expect(noes.stdout.indexOf(ASK_CLAUDE)).toBeLessThan(noes.stdout.indexOf(ASK_AGY))
  expect(noes.stdout).toMatch(/\n\nNothing was changed\.\n$/)
  expect(noes.stdout).not.toContain('Added')
  expect(existsSync(place.vibesquad)).toBe(false)
  const ran = await place.cli(packed, [], { extra: terminal, answers: [[ASK_CLAUDE, 'n\n'], [ASK_AGY, 'y\n']] })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(ran.stdout).toContain(`vibesquad is in Antigravity.\n\nAdded:\n  ${IN_AGY}\n  ${HELPER}\n`)
  expect(place.claudeChanges()).toEqual([])
  expect(place.agyChanges()).toEqual([`install ${ours()}`])
})

test('setup --yes with both adds both, and the JSON names both plugins', async () => {
  expect(await json(['setup'])).toMatchObject({
    ok: true, needs: [], installed: [IN_CLAUDE, IN_AGY, HELPER],
    next: `You can write a first draft right now, with the commands in \`guide\`. vibesquad's own tools load once the maker does this:
${RELOAD_CLAUDE}
${RELOAD_AGY}`,
  })
  expect(place.claudeChanges()).toEqual([`marketplace add ${join(place.vibesquad, 'current/plugin')}`, 'install vibesquad@vibesquad'])
  expect(place.agyChanges()).toEqual([`install ${ours()}`])
})

test('a later setup updates only where vibesquad is, and asks a person about the other one', async () => {
  await place.cli(packed, ['setup', 'claude', '--yes'])
  const other = 'Antigravity is on this computer too. To add vibesquad to it: npx vibesquad.lol setup antigravity'
  const update = JSON.parse((await place.cli(newer, ['setup', '--json'])).stdout)
  expect(update).toMatchObject({ ok: true, installed: [IN_CLAUDE, HELPER] })
  expect(update.next).toContain(other)
  expect(place.claudeChanges().slice(2)).toEqual(['marketplace update vibesquad', 'update vibesquad@vibesquad'])
  expect(place.agyChanges()).toEqual([])
  const too = 'Add vibesquad to Antigravity too? [Y/n] '
  const no = await place.cli(newer, [], { extra: terminal, answers: [[too, 'n\n']] })
  expect(no).toMatchObject({ code: 0, stdout: expect.stringContaining('vibesquad 0.2.0 is in Claude Code.\n') })
  expect(no.stdout).toContain('\nNot connected to an account yet. Your first post connects this computer.\nNothing to do.')
  expect(no.stdout).not.toContain(other)
  expect(place.agyChanges()).toEqual([])
  // Antigravity is new, so its drafts question comes between.
  const drafts = 'May Antigravity write private drafts, with pictures from this computer, and remember how you want your posts, without asking each time? Creating a project and posting will still ask. [y/N] '
  const yes = await place.cli(newer, [], { extra: terminal, answers: [[too, 'y\n'], [CONNECT, 'n\n'], [drafts, 'n\n']] })
  expect(yes.stdout).toContain('vibesquad 0.2.0 is in Claude Code and Antigravity.\n')
  expect(yes.stdout.split(drafts)[1]).toContain(`${RELOAD_AGY}\n${WHAT_TO_SAY}\n`)
  expect(place.agyChanges()).toEqual([`install ${ours()}`])
  // Once it's in both, nobody is asked again.
  const again = await place.cli(newer, [], { extra: terminal })
  expect(again.stdout).not.toContain('Add vibesquad')
  expect(again.stdout).toContain('vibesquad 0.2.0 is in Claude Code and Antigravity.\n')
  expect(again.stdout).toContain('\nNot connected to an account yet. Your first post connects this computer.\nNothing to do.')
})

test('setup antigravity adds it to Antigravity only; setup antigravity without agy says how to get it', async () => {
  expect(await json(['setup', 'antigravity'])).toMatchObject({ ok: true, installed: [IN_AGY, HELPER] })
  expect(place.claudeChanges()).toEqual([])
  expect(place.agyChanges()).toEqual([`install ${ours()}`])
  // And the other one can come later, by name.
  expect(await json(['setup', 'claude'])).toMatchObject({ ok: true, installed: [IN_CLAUDE, HELPER] })
  expect(place.claudeChanges()).toHaveLength(2)

  place = makeHome()
  place.set('agy-broken')
  const before = listing(place.home)
  const ran = await place.cli(packed, ['setup', 'antigravity', '--yes'])
  expect(ran).toMatchObject({
    code: 1, stdout: '',
    stderr: "vibesquad couldn't find Antigravity’s agy command that works, so nothing was changed. Get it from https://antigravity.google, then run this again.\n",
  })
  expect(listing(place.home)).toEqual(before)
  expect(place.claudeChanges()).toEqual([])
  expect((await place.cli(packed, ['setup', 'gemini'])).stdout).toContain('vibesquad doesn\'t know "gemini".')
})

test('with neither agent, setup says so and changes nothing', async () => {
  place.set('claude-broken')
  rmSync(join(place.bin, 'agy'))
  const before = listing(place.home)
  const ran = await place.cli(packed, ['setup', '--yes'])
  expect(ran).toMatchObject({
    code: 1, stdout: '',
    stderr: "vibesquad couldn't find Claude Code or Antigravity on this computer, so nothing was changed. It works with Claude Code’s claude command " +
      "and Antigravity’s agy command. If one of them works when you type it, put the folder it is in on your PATH, then run this again.\n",
  })
  expect(JSON.parse((await place.cli(packed, ['setup', '--json'])).stdout)).toMatchObject({ ok: false, installed: [], needs: ['The claude or agy command'] })
  expect(listing(place.home)).toEqual(before)
})

test('status lists each agent, and says how to put back a plugin that is off, missing or an imported copy', async () => {
  await json(['setup'])
  expect(await statusOf()).toMatchObject({
    said: expect.stringMatching(/^vibesquad 0\.1\.0 is in Claude Code and Antigravity\.\n/),
    reply: { ok: true, agents: [{ id: 'claude', plugin: 'on' }, { id: 'antigravity', plugin: 'on' }] },
  })
  await agy('disable', 'vibesquad')
  expect(await statusOf()).toMatchObject({
    said: expect.stringMatching(/^vibesquad 0\.1\.0 is in Claude Code\.\nIt's turned off in Antigravity\. To turn it on: agy plugin enable vibesquad\n/),
    reply: { ok: false, agents: [{ id: 'claude', plugin: 'on' }, { id: 'antigravity', plugin: 'off' }] },
  })
  await agy('enable', 'vibesquad')
  place.set('agy-imported', 'vibesquad')
  expect(await statusOf()).toMatchObject({
    said: expect.stringMatching(/\nAntigravity has an old copy of it\. To put vibesquad's own back, run: npx vibesquad\.lol\n/),
    reply: { ok: false, agents: [{ id: 'claude', plugin: 'on' }, { id: 'antigravity', plugin: 'imported' }] },
  })
  place.unset('agy-imported')
  const lists = place.claudeLists()
  place.setClaudeLists({ ...lists, plugins: [{ ...lists.plugins[0], enabled: false }] })
  expect((await statusOf()).said).toMatch(/^vibesquad 0\.1\.0 is in Antigravity\.\nIt's turned off in Claude Code\. To turn it on: claude plugin enable vibesquad@vibesquad\n/)
  place.setClaudeLists({ ...lists, plugins: [] })
  await agy('uninstall', 'vibesquad')
  expect(await statusOf()).toMatchObject({
    said: expect.stringMatching(/^vibesquad 0\.1\.0 is on this computer\.\nIt isn't in Claude Code\. To put it back, run: npx vibesquad\.lol\nIt isn't in Antigravity\. To put it back, run: npx vibesquad\.lol\n/),
    reply: { ok: false, agents: [{ id: 'claude', plugin: 'missing' }, { id: 'antigravity', plugin: 'missing' }] },
  })
  place.set('agy-lists-nothing')
  expect((await statusOf()).said).toContain("\nIt isn't in Antigravity. To put it back, run: npx vibesquad.lol\n")
  mkdirSync(installed(), { recursive: true })
  writeFileSync(join(installed(), 'plugin.json'), '{')
  expect((await statusOf()).said).toContain("\nAntigravity didn't answer, so this can't tell if the plugin is there.\n")
})

describe('someone who uses Claude Code, with an agy that can’t list its plugins', () => {
  const settings = () => join(place.agyHome, 'antigravity-cli/settings.json')
  beforeEach(async () => {
    // They said no to Antigravity.
    const ran = await place.cli(packed, [], { extra: terminal, answers: [[ASK_CLAUDE, '\n'], [ASK_AGY, 'n\n'], [CONNECT, 'n\n'], [DRAFTS_CLAUDE, 'n\n']] })
    expect(ran, ran.stderr + place.log()).toMatchObject({ code: 0, stderr: '' })
    place.set('agy-lists-nothing')
  })

  test('a later setup and status don’t say Antigravity failed', async () => {
    const again = await place.cli(packed, ['setup', '--yes'])
    expect(again).toMatchObject({ code: 0, stdout: expect.stringContaining('vibesquad 0.1.0 is in Claude Code.\nNothing to do.') })
    expect(again.stdout).not.toContain("couldn't add itself")
    const { said, reply } = await statusOf()
    expect(said).not.toContain("didn't answer")
    expect(reply).toMatchObject({ ok: true, agents: [{ id: 'claude', plugin: 'on' }] })
    expect(place.agyChanges()).toEqual([])
  })

  test('drafts allow writes rules only in Claude Code', async () => {
    const ran = await place.installed(['drafts', 'allow'])
    expect(ran).toMatchObject({ code: 0, stderr: '' })
    expect(ran.stdout).not.toContain('Antigravity')
    expect(existsSync(settings())).toBe(false)
  })

  test('uninstall leaves ~/.gemini alone and says nothing is left', async () => {
    const cli = join(place.agyHome, 'antigravity-cli')
    for (const folder of ['plugin_data/vibesquad', 'mcp/vibesquad_vibesquad']) mkdirSync(join(cli, folder), { recursive: true })
    const before = listing(place.agyHome)
    const ran = await place.installed(['uninstall', '--yes'])
    expect(ran, ran.stderr + place.log()).toMatchObject({ code: 0 })
    expect(ran.stdout).not.toContain('Antigravity')
    expect(ran.stdout).toContain('vibesquad is off this computer.')
    expect(listing(place.agyHome)).toEqual(before)
    expect(place.agyChanges()).toEqual([])
  })
})

test('at a terminal with both, the last lines are the account, the reload line for each agent, and what to say', async () => {
  const ran = await place.cli(packed, [], { extra: terminal, answers: [[ASK_CLAUDE, '\n'], [ASK_AGY, '\n']] })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  // How to take it out comes right after what was added, and what to do now comes last.
  expect(ran.stdout).toMatch(new RegExp(`vibesquad is in Claude Code and Antigravity\\.\\n\\nAdded:\\n  ${IN_CLAUDE}\\n  ${IN_AGY}\\n  ${HELPER.replace(/[.~]/g, '\\$&')}\\nTo take it out again: [^\\n]+ uninstall\\n`))
  const last = ['Not connected to an account yet. Your first post connects this computer.', RELOAD_CLAUDE, RELOAD_AGY, WHAT_TO_SAY]
  expect(ran.stdout).toMatch(new RegExp(`\\n${last.join('\n').replace(/[./]/g, '\\$&')}\\n$`))
})

test('a failure in one agent is said, and the other one still gets vibesquad', async () => {
  place.set('agy-refuses')
  const reply = await json(['setup'])
  expect(reply).toMatchObject({ ok: true, installed: [IN_CLAUDE, HELPER], needs: ['A newer Antigravity'] })
  expect(reply.next).toMatch(/^vibesquad couldn't add itself to Antigravity\. Update it with agy update, then run this again\.\n/)
  expect(place.claudeLists().plugins).toHaveLength(1)
})

test('an update tells a person, and an agent, each agent’s own step to load it', async () => {
  await json(['setup'])
  const update = JSON.parse((await place.cli(newer, ['setup', '--json'])).stdout)
  expect(update.next).toBe(`vibesquad was updated. Ask the maker to do this, to use it:\n${RELOAD_CLAUDE}\n${RELOAD_AGY}`)
  rmSync(join(place.vibesquad, 'versions/0.2.0/plugin/plugins/vibesquad/.mcp.json'))
  const back = await place.cli(newer, ['setup'], { extra: terminal })
  expect(back.stdout).toContain(`It had a part missing, and that is back.\n${RELOAD_CLAUDE}\n${RELOAD_AGY}\n`)
  expect(back.stdout).not.toMatch(/restart|Claude Code and Antigravity to/i)
})

test('when vibesquad is in no agent any more, setup asks as the first time, and leaves an agent the person didn’t pick alone', async () => {
  // Someone who uses only Antigravity, with Claude Code also on the computer.
  await place.cli(packed, ['setup', 'antigravity', '--yes'])
  await agy('uninstall', 'vibesquad')
  const ran = await place.cli(packed, [], { extra: terminal, answers: [[ASK_CLAUDE, 'n\n'], [ASK_AGY, 'y\n']] })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(ran.stdout).toContain('the vibesquad plugin to the agents you pick')
  expect(ran.stdout).not.toContain('too?')
  expect(place.claudeChanges()).toEqual([])
  expect(place.agyPlugins()).toMatchObject([{ name: 'vibesquad', enabled: true }])
  // Two noes change nothing.
  await agy('uninstall', 'vibesquad')
  const noes = await place.cli(packed, [], { extra: terminal, answers: [[ASK_CLAUDE, 'n\n'], [ASK_AGY, 'n\n']] })
  expect(noes.stdout).toMatch(/Nothing was changed\.\n$/)
  expect(place.claudeChanges()).toEqual([])
  expect(place.agyPlugins()).toEqual([])
})

/** As a browser that goes to the page. `fetch` says that it doesn't. */
const open = (url: string, headers = {}) => new Promise<{ text: string; cookie?: string }>((resolve, reject) => {
  get(url, { headers, agent: false }, async (response) => {
    let text = ''
    for await (const part of response.setEncoding('utf8')) text += part
    resolve({ text, cookie: response.headers['set-cookie']?.[0] })
  }).on('error', reject)
})
/** The creatures on the pages of a link from setup: while it connects goes by the same way as after it failed. */
async function creaturesFor(args: string[], change: (link: Record<string, unknown>) => void = () => {}): Promise<string[]> {
  const { connect } = await json(args)
  const file = join(place.vibesquad, 'connect.json')
  const seen: string[][] = []
  const headers = { cookie: (await open(connect.link)).cookie!.split(';')[0] }
  const page = async (url: string) => {
    const { text: html } = await open(url, headers)
    expect(html).toContain('<h1>')
    seen.push([...html.matchAll(/<img class="creature" alt="([^"]*)"/g)].map(([, alt]) => alt))
  }
  for (const values of [{ status: 'failed', why: 'offline' }, { status: 'dropped' }]) {
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    Object.assign(saved.links.at(-1), values)
    change(saved.links.at(-1))
    writeFileSync(file, JSON.stringify(saved))
    await page(values.status === 'failed' ? connect.link.replace('/c/', '/connected/') : connect.link)
  }
  expect(seen[1]).toEqual(seen[0])
  return seen[0]
}
const [CRAB, APPLE] = ['The crab (Claude Code)', 'The apple (Antigravity)']

test('the pages of a link from setup show the creatures of the agents vibesquad is in, and none when that isn’t known', async () => {
  expect(await creaturesFor(['setup', '--yes'])).toEqual([CRAB, APPLE])
  // As a helper from before this one saved it.
  expect(await creaturesFor(['setup', '--yes'], (link) => { delete link.agents })).toEqual([])
  // `connect` looks for itself.
  const { link } = JSON.parse((await place.installed(['connect', '--json'])).stdout)
  const { links } = JSON.parse(readFileSync(join(place.vibesquad, 'connect.json'), 'utf8'))
  expect(link).toContain(links.at(-1).page)
  expect(links.at(-1).agents).toEqual(['claude_code', 'antigravity'])
})

test('with one of the two agents, the pages of a link from setup show only that one’s creature', async () => {
  expect(await creaturesFor(['setup', 'antigravity', '--yes'])).toEqual([APPLE])
  place = makeHome()
  expect(await creaturesFor(['setup', 'claude', '--yes'])).toEqual([CRAB])
  // Setup for the other one adds to it.
  expect(await creaturesFor(['setup', 'antigravity', '--yes'])).toEqual([CRAB, APPLE])
})
