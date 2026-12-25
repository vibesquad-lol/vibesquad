import fs, { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { allowDrafts as allowIn, askEachTime, describeDrafts as describeIn, hasRules, replaceFile, RULE_SETS } from '../src/permissions.ts'
import { liveIn, makeHome, pack, removeTemporaryFolders, type Home } from './home.ts'

vi.setConfig({ testTimeout: 60_000 })
let packed: string
let place: Home
let file: string
beforeAll(async () => { packed = await pack() })
beforeEach(() => {
  place = makeHome()
  liveIn(place, vi.stubEnv)
  file = join(place.home, '.claude/settings.json')
  mkdirSync(dirname(file))
})
afterEach(() => void vi.unstubAllEnvs())
afterAll(removeTemporaryFolders)

/** As after setup, for what doesn't need the whole helper. */
function made() {
  mkdirSync(place.vibesquad, { mode: 0o700 })
  writeFileSync(join(place.vibesquad, '.made-by-vibesquad'), '')
  mkdirSync(join(place.vibesquad, 'current'))
  writeFileSync(join(place.vibesquad, 'current/package.json'), '{"version":"0.1.0"}')
}
const now = () => readFileSync(file, 'utf8')
const own = 'mcp__plugin_vibesquad_vibesquad__'
const RULES = RULE_SETS.claude.rules
// Most tests here are about Claude Code's rules alone, and the ones about Antigravity's come last.
const allowDrafts = () => allowIn(['claude'])
const describeDrafts = () => describeIn(['claude'])[0]
/** For a test of a setup where only Claude Code is on the computer. */
const claudeOnly = () => place.set('agy-broken')

test('the rules are the skill and the tools it may use, one by one, and never the two that others can see something of', () => {
  const skill = readFileSync(join(import.meta.dirname, '../plugin/plugins/vibesquad/skills/vibesquad-post/SKILL.md'), 'utf8')
  const inSkill = /^allowed-tools: (.*)$/m.exec(skill)![1].split(', ')
  expect(RULES).toEqual(['Skill(vibesquad:vibesquad-post)', ...inSkill])
  expect(RULES).toEqual(['Skill(vibesquad:vibesquad-post)', ...['get_status', 'save_note', 'save_feedback', 'preview_draft', 'attach_media', 'remove_media'].map((name) => own + name)])
  expect(RULES.join()).not.toMatch(/\*|setup_project|submit_draft/)
})

test.each<[string, string]>([
  ['two spaces', '{\n  "model": "opus",\n  "permissions": {\n    "allow": [\n      "Bash(ls)",\n      "Read"\n    ],\n    "deny": []\n  }\n}\n'],
  ['tabs, and allow before something else', '{\n\t"permissions": {\n\t\t"allow": [\n\t\t\t"Read"\n\t\t],\n\t\t"defaultMode": "plan"\n\t},\n\t"model": "opus"\n}'],
  ['four spaces and an empty allow', '{\n    "permissions": {\n        "allow": []\n    }\n}\n'],
  ['lines as on Windows', '{\r\n  "model": "opus",\r\n  "permissions": {\r\n    "deny": ["Read(./.env)"]\r\n  }\r\n}\r\n'],
  ['one line', '{"model":"opus"}'],
  ['one line with room', '{ "permissions": { "allow": [ "Read" ] }, "model": "opus" }'],
  ['a list on one line', '{\n  "permissions": {\n    "allow": ["Read", "Bash(ls)"]\n  }\n}\n'],
  ['nothing in it', '{}\n'], ['nothing in permissions', '{\n  "permissions": {}\n}\n'],
  ['no permissions', '{\n  "hooks": {\n    "Stop": []\n  }\n}\n'],
  ['what a program would write in another way', '{\n  "z": 1.0,\n  "10": 1e3,\n  "2": 12345678901234567890,\n  "a": "\\u00e9 \\/ ]}\\" [{",\n\n  "env": { "permissions": "[" }\n}\n'],
])('a yes adds the rules and leaves the rest of the settings as they are, and undoing it gives the same file again: %s', async (_what, text) => {
  made()
  writeFileSync(file, text)
  expect(describeDrafts().drafts).toBe('ask')
  await allowDrafts()
  const before = JSON.parse(text)
  expect(JSON.parse(now())).toEqual({ ...before, permissions: { ...before.permissions, allow: [...before.permissions?.allow ?? [], ...RULES] } })
  // Every line that was there still is, but for a comma, and the new ones look like them.
  for (const line of text.split('\n').filter((line) => line.length > 12 && text.includes('\n ') && !/allow|\{\}/.test(line))) expect(now()).toContain(line.replace(/,?\r?$/, ''))
  if (text.includes('\r\n')) expect(now().replaceAll('\r\n', '')).not.toContain('\n')
  if (!text.includes('\n')) expect(now()).not.toContain('\n')
  if (text.includes('\t')) expect(now()).toContain(`\n\t\t\t"${RULES[0]}",\n\t\t\t"`)
  expect(describeDrafts().drafts).toBe('allow')
  const once = now()
  await allowDrafts()
  expect(now()).toBe(once)
  await askEachTime()
  expect(now()).toBe(text)
  expect(describeDrafts().drafts).toBe('ask')
  expect(readdirSync(place.vibesquad)).toEqual(['.made-by-vibesquad', 'current'])
  expect(readdirSync(dirname(file))).toEqual(['settings.json'])
})

test('settings are made when there are none, and go away again', async () => {
  made()
  await allowDrafts()
  expect(now()).toBe(`${JSON.stringify({ permissions: { allow: RULES } }, null, 2)}\n`)
  expect(statSync(file).mode & 0o777).toBe(0o600)
  await askEachTime()
  expect(existsSync(file)).toBe(false)

  // With something of the maker's in them by then, they stay.
  await allowDrafts()
  writeFileSync(file, JSON.stringify({ ...JSON.parse(now()), model: 'opus' }))
  await askEachTime()
  expect(JSON.parse(now())).toEqual({ model: 'opus' })
})

test('a rule that the maker had already, or added later, stays', async () => {
  made()
  writeFileSync(file, JSON.stringify({ permissions: { allow: [RULES[2], 'Read'] } }))
  await allowDrafts()
  expect(JSON.parse(now()).permissions.allow.toSorted()).toEqual([...RULES, 'Read'].toSorted())
  const { permissions } = JSON.parse(now())
  writeFileSync(file, JSON.stringify({ permissions: { allow: ['Bash(ls)', ...permissions.allow, `${own}submit_draft`] } }))
  await askEachTime()
  expect(JSON.parse(now())).toEqual({ permissions: { allow: ['Bash(ls)', RULES[2], 'Read', `${own}submit_draft`] } })
  await askEachTime()
  expect(JSON.parse(now()).permissions.allow).toHaveLength(4)
})

test('a link stays a link, and the file it goes to keeps its permissions', async () => {
  made()
  const real = join(place.home, 'dotfiles/claude.json')
  mkdirSync(dirname(real))
  writeFileSync(real, '{}')
  chmodSync(real, 0o640)
  symlinkSync('../dotfiles/claude.json', file)
  await allowDrafts()
  expect(readlinkSync(file)).toBe('../dotfiles/claude.json')
  expect(lstatSync(real).isFile()).toBe(true)
  expect(statSync(real).mode & 0o777).toBe(0o640)
  expect(JSON.parse(readFileSync(real, 'utf8')).permissions.allow).toEqual(RULES)
  expect(readdirSync(dirname(real))).toEqual(['claude.json'])
  await askEachTime()
  expect(readFileSync(real, 'utf8')).toBe('{}')
})

test.each<[string, string | (() => void), string]>([
  ['not JSON', '{"model": }', 'isn’t valid JSON'], ['a comment in it', '{\n  // mine\n  "model": "opus"\n}', 'isn’t valid JSON'], ['empty', '', 'isn’t valid JSON'],
  ['a list', '[]', 'something else in it than'], ['permissions that are a list', '{"permissions":[]}', 'something else in it than'],
  ['permissions that are null', '{"permissions":null}', 'something else in it than'], ['allow that is text', '{"permissions":{"allow":"Read"}}', 'something else in it than'],
  ['allow with a number in it', '{"permissions":{"allow":["Read",5]}}', 'something else in it than'],
  ['a file that can’t be written', () => { writeFileSync(file, '{}'); chmodSync(file, 0o444) }, 'can’t be changed'],
  ['a folder that can’t be written', () => { writeFileSync(file, '{}'); chmodSync(dirname(file), 0o555) }, 'can’t be changed'],
  ['a link to nothing', () => symlinkSync('nowhere', file), 'can’t be changed'], ['a folder in its place', () => mkdirSync(file), 'can’t be changed'],
])('settings that vibesquad can’t be sure about stay untouched, and it says so: %s', async (_what, how, says) => {
  made()
  if (typeof how === 'string') writeFileSync(file, how)
  else how()
  await expect(allowDrafts()).rejects.toThrow(says)
  await expect(allowDrafts()).rejects.toThrow('~/.claude/settings.json')
  chmodSync(dirname(file), 0o700)
  if (typeof how === 'string') expect(now()).toBe(how)
  expect(readdirSync(dirname(file))).toEqual(['settings.json'])
  expect(existsSync(join(dirname(file), 'nowhere'))).toBe(false)
  expect(readdirSync(place.vibesquad)).not.toContain('allowed.json')
  expect(describeDrafts().drafts).toBe('ask')
})

test('settings that changed in the meantime are not replaced', () => {
  writeFileSync(file, '{"model":"haiku"}')
  expect(() => replaceFile(file, '{"model":"opus"}', '{}')).toThrow('changed just now')
  expect(now()).toBe('{"model":"haiku"}')
  expect(() => replaceFile(file, null, '{}')).toThrow('changed just now')
  expect(now()).toBe('{"model":"haiku"}')
  rmSync(file)
  expect(() => replaceFile(file, '{"model":"opus"}', '{}')).toThrow('changed just now')
  expect(readdirSync(dirname(file))).toEqual([])
})

test('settings that change while the new ones are being written are not replaced', () => {
  writeFileSync(file, '{"model":"opus"}')
  const { fsyncSync } = fs
  fs.fsyncSync = (at) => {
    fsyncSync(at)
    writeFileSync(file, '{"model":"haiku"}')
  }
  syncBuiltinESMExports()
  try {
    expect(() => replaceFile(file, '{"model":"opus"}', '{}')).toThrow('changed just now')
  } finally {
    fs.fsyncSync = fsyncSync
    syncBuiltinESMExports()
  }
  expect(now()).toBe('{"model":"haiku"}')
  expect(readdirSync(dirname(file))).toEqual(['settings.json'])
})

test.each([
  ['ask', 'mcp__*', 'keep asking'], ['ask', 'mcp__plugin_vibesquad_vibesquad', 'keep asking'], ['ask', 'Skill', 'keep asking'],
  ['ask', RULES[3], 'keep asking'], ['deny', `${own}*`, 'won’t'], ['deny', '*', 'won’t'], ['deny', 'Skill(vibesquad:*)', 'won’t'], ['deny', 'Skill(skill:vibesquad-post)', 'won’t'], ['deny', 'Skill(vibesquad *)', 'won’t'],
])('a rule of the maker in %s wins, stays, and is named: %s', async (list, rule, says) => {
  made()
  writeFileSync(file, JSON.stringify({ permissions: { [list]: ['Bash(rm *)', rule] } }))
  const said = await allowDrafts()
  expect(said).toContain(says)
  expect(said).toContain(rule)
  expect(said).not.toContain('Bash')
  expect(JSON.parse(now()).permissions[list]).toEqual(['Bash(rm *)', rule])
  // The command can't change it then, so nothing says that it can.
  for (const { drafts, line } of [describeDrafts(), (await askEachTime(), describeDrafts())]) {
    expect(drafts).toBe(list === 'deny' ? 'blocked' : 'ask')
    expect(line).toContain(`permissions.${list}`)
    expect(line).toContain(rule)
    expect(line).not.toContain('vibesquad drafts')
  }
})

test.each([['ask', 'ask'], ['deny', 'blocked']])('when all the rules are the maker’s own, and one in %s too, drafts ask says what is true', async (list, drafts) => {
  made()
  const text = JSON.stringify({ permissions: { allow: RULES, [list]: [RULES[3]] } })
  writeFileSync(file, text)
  for (const said of [await askEachTime(), await allowDrafts()]) {
    expect(said).not.toMatch(/doesn’t ask|may write|To undo it/)
    expect(said).toContain(`permissions.${list}`)
    expect(said).toContain(RULES[3])
  }
  expect(describeDrafts().drafts).toBe(drafts)
  expect(now()).toBe(text)
})

test.each([`${own}*`, 'mcp__plugin_vibesquad_vibesquad'])('a wide rule of the maker in allow counts, and nothing says that the rest still asks: %s', async (wide) => {
  made()
  writeFileSync(file, JSON.stringify({ permissions: { allow: [wide] } }))
  expect(describeDrafts().drafts).toBe('ask')
  const said = await allowDrafts()
  expect(JSON.parse(now()).permissions.allow).toEqual([wide, RULES[0]])
  expect(said).not.toContain('still ask')
  expect(said).toContain(`doesn’t ask before creating a project and posting either, because of a rule of your own: ${wide}`)
  expect(describeDrafts().drafts).toBe('allow')
  await askEachTime()
  expect(JSON.parse(now()).permissions.allow).toEqual([wide])

  const text = JSON.stringify({ permissions: { allow: [wide, 'Skill(vibesquad:vibesquad-post)'], ask: [`${own}submit_draft`] } })
  writeFileSync(file, text)
  expect(hasRules('claude')).toBe(true)
  expect(describeDrafts()).toMatchObject({ drafts: 'allow', line: expect.stringContaining('rules of your own') })
  expect(describeDrafts().line).not.toContain('vibesquad drafts')
  const again = await allowDrafts()
  expect(again).toContain('doesn’t ask before creating a project either')
  expect(again).not.toContain('To undo it')
  expect(await askEachTime()).toContain('rules of your own')
  expect(now()).toBe(text)
})

test.each(['mcp__*', '*', 'mcp__plugin_vibesquad_*', 'mcp__plugin_vibesquad', `${own}save_*`, `${own}preview_draft(x)`])('a rule in allow that doesn’t cover it all, or that Claude Code skips, doesn’t count: %s', async (rule) => {
  made()
  writeFileSync(file, JSON.stringify({ permissions: { allow: [rule, RULES[0]] } }))
  expect(describeDrafts().drafts).toBe('ask')
  expect(hasRules('claude')).toBe(false)
  expect(await allowDrafts()).toContain('Creating a project and posting still ask.')
  expect(describeDrafts().drafts).toBe('allow')
})

test.each(['{}\n', '{\n  "model": "opus"\n}\n', '{"permissions":{"deny":["Read(./.env)"]}}', null, '{"permissions":{"allow":[]}}'])('rules that the maker took out by hand leave nothing of ours behind: %j', async (text) => {
  made()
  if (text !== null) writeFileSync(file, text)
  const byHand = async (change: (permissions: any) => void) => {
    await allowDrafts()
    const settings = JSON.parse(now())
    change(settings.permissions)
    writeFileSync(file, JSON.stringify(settings))
    await askEachTime()
    if (text === null) expect(existsSync(file)).toBe(false)
    else expect(JSON.parse(now())).toEqual(JSON.parse(text))
    expect(existsSync(join(place.vibesquad, 'allowed.json'))).toBe(false)
  }
  await byHand((permissions) => (permissions.allow = []))
  if (!text?.includes('allow')) await byHand((permissions) => delete permissions.allow)
})

test('a rule of the maker about something else is not mentioned', async () => {
  made()
  writeFileSync(file, JSON.stringify({ permissions: { ask: ['Bash', 'mcp__github', 'Skill(deploy *)', 'Skill(vibe *)', `${own}submit_draft`, `${RULES[3]}(x)`], deny: 5 } }))
  expect(await allowDrafts()).not.toMatch(/rule of your own/)
  expect(describeDrafts().drafts).toBe('allow')
})

test('Claude Code’s settings can be in another folder, and each one that got rules is cleaned up', async () => {
  made()
  const other = join(place.home, 'claude two')
  mkdirSync(other)
  writeFileSync(join(other, 'settings.json'), '{"model":"opus"}')
  await allowDrafts()
  vi.stubEnv('CLAUDE_CONFIG_DIR', other)
  expect(describeDrafts().drafts).toBe('ask')
  expect(await allowDrafts()).toContain('claude two')
  expect(JSON.parse(readFileSync(join(other, 'settings.json'), 'utf8')).permissions.allow).toEqual(RULES)
  vi.stubEnv('CLAUDE_CONFIG_DIR', undefined)
  await askEachTime()
  expect(existsSync(file)).toBe(false)
  expect(readFileSync(join(other, 'settings.json'), 'utf8')).toBe('{"model":"opus"}')
})

test('only rules of ours are ever taken out, whatever the note about them says', async () => {
  made()
  const text = JSON.stringify({ permissions: { allow: ['Read', RULES[0]] } })
  writeFileSync(file, text)
  for (const note of ['{', '[]', '{"files":5}', JSON.stringify({ files: [null, { path: 5 }, { path: file, rules: ['Read'] }, { path: 'settings.json', rules: RULES }] })]) {
    writeFileSync(join(place.vibesquad, 'allowed.json'), note)
    await askEachTime()
    expect(now(), note).toBe(text)
  }
})

const question = 'May Claude Code write private drafts, with pictures from this computer, and remember how you want your posts, without asking each time? Creating a project and posting will still ask. [y/N] '
const add = 'Add vibesquad to Claude Code? [Y/n] '
const connect = 'Connect this computer to your vibesquad account? [Y/n] '
const extra = { AT_A_TERMINAL: 'yes' }
const status = async () => JSON.parse((await place.installed(['status', '--json'])).stdout)

test.each([['y\n', true], ['Yes\n', true], ['\n', false], ['n\n', false], ['what\n', false], ['\x03', false], ['\x04', false]])('setup asks a person once if drafts are fine: %j', async (answer, isYes) => {
  claudeOnly()
  writeFileSync(file, '{"model":"opus"}')
  const ran = await place.cli(packed, ['setup'], { extra, answers: [[add, 'y\n'], [connect, 'n\n'], [question, answer]] })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(ran.stdout.split(question)).toHaveLength(2)
  // What to do next comes last, where it is read.
  expect(ran.stdout.split(question)[1]).toMatch(/Not connected to an account yet\. Your first post connects this computer\.\nIf Claude Code is open, type \/reload-plugins in it\.\nThen open a project and say: write a vibesquad post\.\n$/)
  expect(ran.stdout).not.toContain('guide')
  expect(ran.stdout).not.toContain('Nothing was changed')
  expect(now()).toBe(isYes ? JSON.stringify({ model: 'opus', permissions: { allow: RULES } }) : '{"model":"opus"}')
  expect((await status()).drafts).toBe(isYes ? 'allow' : 'ask')
  // Already connected: it doesn't come up again.
  expect((await place.cli(packed, ['setup'], { extra, answers: [] })).stdout).not.toContain('May Claude Code')
})

test.each<[string, [string, string][], boolean]>([
  ['yes and Enter while setup works', [[add, 'y\r'], ['This takes a few seconds.', 'y\r'], [connect, 'n\r'], [question, '\r']], false],
  ['yes without Enter while setup works', [[add, 'y\r'], ['This takes a few seconds.', 'y'], [connect, 'n\r'], [question, '\r']], false],
  ['both at once', [[add, 'y\ry\ry'], [connect, 'n\r'], [question, '\r']], false],
  ['yes to the question itself', [[add, 'y\r'], ['This takes a few seconds.', 'n\rn'], [connect, 'n\r'], [question, 'y\r']], true],
  ['Ctrl+C at the question', [[add, 'y\r'], [connect, 'n\r'], [question, '\x03']], false],
])('only a yes to the question on the screen counts: %s', async (_what, answers, isYes) => {
  claudeOnly()
  writeFileSync(file, '{"model":"opus"}')
  place.set('npm-takes', '1500')
  const ran = await place.inTerminal(place.node, [join(packed, 'cli.mjs'), 'setup'], { answers })
  expect(ran.code, ran.stdout).toBe(0)
  expect(ran.stdout).toContain(question)
  expect(now()).toBe(isYes ? JSON.stringify({ model: 'opus', permissions: { allow: RULES } }) : '{"model":"opus"}')
})

test('a yes typed before uninstall asks doesn’t count either', async () => {
  expect((await place.cli(packed, ['setup', '--yes'])).code).toBe(0)
  const take = 'Take vibesquad off this computer? [y/N] '
  const ran = await place.inTerminal('/bin/sh', ['-c', 'echo ready; sleep 1; exec "$0" "$@"', place.node, join(packed, 'cli.mjs'), 'uninstall'], { answers: [['ready', 'y\r'], [take, '\r']] })
  expect(ran.stdout).toContain('Nothing was changed.')
  expect(existsSync(place.launcher)).toBe(true)
})

test('setup doesn’t ask when the rules are there already, or when the person says no to all of it', async () => {
  claudeOnly()
  const no = await place.cli(packed, ['setup'], { extra, answers: [[add, 'n\n']] })
  expect(no.stdout).not.toContain('May Claude Code')
  writeFileSync(file, JSON.stringify({ permissions: { allow: RULES } }))
  const ran = await place.cli(packed, ['setup'], { extra, answers: [[add, 'y\n']] })
  expect(ran).toMatchObject({ code: 0, stdout: expect.not.stringContaining('May Claude Code') })
  expect((await place.installed(['uninstall', '--yes'])).code).toBe(0)
  // Also without a person there, where an answer that never comes can't hide the question.
  expect(JSON.parse((await place.cli(packed, ['setup', '--json'])).stdout)).not.toHaveProperty('askTheMaker')
  expect((await place.installed(['uninstall', '--yes'])).code).toBe(0)
  expect(now()).toBe(JSON.stringify({ permissions: { allow: RULES } }))
})

test('without a person there, setup allows nothing, and tells the agent what to ask and what to run after a yes', async () => {
  claudeOnly()
  writeFileSync(file, '{}')
  const { stdout } = await place.cli(packed, ['setup', '--json'])
  const { askTheMaker } = JSON.parse(stdout)
  expect(askTheMaker.question).toBe(question.replace(' [y/N] ', ''))
  expect(askTheMaker.next).toContain('Only after a clear yes to this question')
  expect(askTheMaker.next).toContain('~/.vibesquad/bin/vibesquad drafts allow claude')
  expect(now()).toBe('{}')
  expect(JSON.parse((await place.cli(packed, ['setup', '--json'])).stdout)).not.toHaveProperty('askTheMaker')
  expect((await place.installed(['uninstall', '--yes'])).code).toBe(0)
  // A person gets one line that is for them.
  const person = await place.cli(packed, ['setup', '--yes'], { extra })
  expect(person.stdout).toContain('\nClaude Code asks before it writes a draft. To change that: ~/.vibesquad/bin/vibesquad drafts allow claude\n')
  expect(person.stdout).not.toMatch(/the maker|May Claude Code|guide/)
  expect(person.stdout).toContain('Then open a project and say: write a vibesquad post.')
  expect((await place.installed(['uninstall', '--yes'])).code).toBe(0)
  const plain = await place.cli(packed, ['setup', '--yes'])
  for (const words of [askTheMaker.question, askTheMaker.next]) expect(plain.stdout).toContain(words)
  expect(now()).toBe('{}')
})

test('vibesquad drafts allow and drafts ask, status, and uninstall', async () => {
  const text = '{\n  "model": "opus"\n}\n'
  writeFileSync(file, text)
  expect(await place.cli(packed, ['drafts', 'allow'])).toMatchObject({ code: 1, stderr: expect.stringContaining('isn\'t set up') })
  expect(existsSync(place.vibesquad)).toBe(false)
  expect((await place.cli(packed, ['setup', '--yes'])).code).toBe(0)
  expect((await place.installed(['status'])).stdout).toContain('Claude Code asks before it writes a draft. To change that: ~/.vibesquad/bin/vibesquad drafts allow claude')
  expect(await place.installed(['drafts', 'allow'])).toMatchObject({ code: 0, stderr: '', stdout: expect.stringContaining('~/.claude/settings.json') })
  expect((await place.installed(['status'])).stdout).toContain('Claude Code may write private drafts without asking. To change that: ~/.vibesquad/bin/vibesquad drafts ask')
  expect(await status()).toMatchObject({ ok: true, drafts: 'allow' })
  expect(JSON.parse((await place.installed(['drafts', 'ask', '--json'])).stdout)).toMatchObject({ ok: true, drafts: 'ask' })
  expect(now()).toBe(text)
  for (const args of [['drafts'], ['drafts', 'dance'], ['drafts', 'allow', 'ask'], ['drafts', '--yes']]) expect((await place.installed(args)).code, args.join()).toBe(2)
  expect(now()).toBe(text)

  expect((await place.installed(['drafts', 'allow'])).code).toBe(0)
  expect(await place.installed(['uninstall', '--yes'])).toMatchObject({ code: 0, stderr: '' })
  expect(now()).toBe(text)
  expect(existsSync(place.vibesquad)).toBe(false)
})

test('uninstall says which rules are left when it can’t take them out', async () => {
  expect((await place.cli(packed, ['setup', '--yes'])).code).toBe(0)
  expect((await place.installed(['drafts', 'allow'])).code).toBe(0)
  const broken = now().replace('{', '{ // mine')
  writeFileSync(file, broken)
  const ran = await place.installed(['uninstall', '--yes', '--json'])
  expect(ran.code).toBe(1)
  const { left } = JSON.parse(ran.stdout)
  expect(left).toHaveLength(1)
  for (const words of ['~/.claude/settings.json', ...RULES]) expect(left[0]).toContain(words)
  expect(now()).toBe(broken)
  expect(existsSync(place.vibesquad)).toBe(false)
})

// Antigravity's rules.
const agyFile = () => join(place.home, '.gemini/antigravity-cli/settings.json')
const agyNow = () => readFileSync(agyFile(), 'utf8')
const writeAgy = (text: string) => {
  mkdirSync(dirname(agyFile()), { recursive: true })
  writeFileSync(agyFile(), text)
}
const AGY_RULES = ['get_status', 'save_note', 'save_feedback', 'preview_draft', 'attach_media', 'remove_media', 'wait_for_post'].map((name) => `mcp(vibesquad_vibesquad/${name})`)
const allowAgy = () => allowIn(['antigravity'])
const ALLOW = '~/.vibesquad/bin/vibesquad drafts allow'
const ASK = '~/.vibesquad/bin/vibesquad drafts ask'
const bothQuestion = 'May Claude Code and Antigravity write private drafts, with pictures from this computer, and remember how you want your posts, without asking each time? Creating a project and posting will still ask. [y/N] '
const agyQuestion = 'May Antigravity write private drafts, with pictures from this computer, and remember how you want your posts, without asking each time? Creating a project and posting will still ask. [y/N] '
const addAgy = 'Add vibesquad to Antigravity? [Y/n] '

test('drafts allow adds the seven Antigravity rules to permissions.allow, and drafts ask takes exactly those out again', async () => {
  made()
  expect(RULE_SETS.antigravity.rules).toEqual(AGY_RULES)
  writeAgy(JSON.stringify({ permissions: { allow: ['command(git)', AGY_RULES[1]] } }))
  expect(describeIn(['antigravity'])).toEqual([{ drafts: 'ask', line: `Antigravity asks before it writes a draft. To change that: ${ALLOW} antigravity` }])
  expect(hasRules('antigravity')).toBe(false)
  expect(await allowAgy()).toBe('The rules for that are in ~/.gemini/antigravity-cli/settings.json.\n' +
    `Antigravity may write private drafts without asking now. Creating a project and posting still ask.\nTo undo it: ${ASK}`)
  expect(JSON.parse(agyNow()).permissions.allow).toEqual(['command(git)', AGY_RULES[1], ...AGY_RULES.filter((rule) => rule !== AGY_RULES[1])])
  expect(describeIn(['antigravity'])).toEqual([{ drafts: 'allow', line: `Antigravity may write private drafts without asking. To change that: ${ASK}` }])
  expect(hasRules('antigravity')).toBe(true)
  expect(existsSync(file)).toBe(false)
  await askEachTime()
  expect(JSON.parse(agyNow()).permissions.allow).toEqual(['command(git)', AGY_RULES[1]])
  expect(describeIn(['antigravity'])[0].drafts).toBe('ask')
})

test('rules from a version with fewer tools still count, and the new one is asked about until the maker allows it', async () => {
  made()
  const older = RULES.filter((rule) => !rule.endsWith('save_feedback'))
  writeFileSync(file, JSON.stringify({ permissions: { allow: older } }))
  expect(describeDrafts()).toEqual({ drafts: 'ask', line: `Claude Code may write private drafts without asking, but still asks before a part of it. To change that: ${ALLOW} claude` })
  await allowDrafts()
  expect(JSON.parse(now()).permissions.allow).toEqual([...older, `${own}save_feedback`])
  expect(describeDrafts().drafts).toBe('allow')
})

test('Antigravity with the rules from before it could wait for a post is told what is missing, and that it asks nothing', async () => {
  made()
  writeAgy(JSON.stringify({ permissions: { allow: AGY_RULES.filter((rule) => !rule.includes('wait_for_post')) } }))
  expect(describeIn(['antigravity'])).toEqual([{ drafts: 'allow', line: 'Antigravity may write private drafts without asking. When you post one, it says so with your next message. ' +
    `To let it say so right away: ${ALLOW} antigravity` }])
})

test('the rest of Antigravity’s settings.json comes through byte for byte', async () => {
  made()
  const before = '{\n    "trustedWorkspaces" : [ "/x" ],\n    "permissions": {\n        "allow": [\n            "command(git)"\n        ],\n        "ask": ["command(*)"]\n    }\n}'
  writeAgy(before)
  await allowAgy()
  expect(JSON.parse(agyNow())).toEqual({ trustedWorkspaces: ['/x'], permissions: { allow: ['command(git)', ...AGY_RULES], ask: ['command(*)'] } })
  expect(agyNow().split('\n').filter((line) => !line.includes('vibesquad_vibesquad')).join('\n').replace('"command(git)",', '"command(git)"')).toBe(before)
  await askEachTime()
  expect(agyNow()).toBe(before)
})

test('a settings.json that wasn’t there is made, and removed again when only our rules were in it', async () => {
  made()
  await allowAgy()
  expect(agyNow()).toBe(`${JSON.stringify({ permissions: { allow: AGY_RULES } }, null, 2)}\n`)
  expect(statSync(agyFile()).mode & 0o777).toBe(0o600)
  await askEachTime()
  expect(existsSync(agyFile())).toBe(false)
  expect(readdirSync(place.vibesquad)).toEqual(['.made-by-vibesquad', 'current'])
})

test.each([
  ['ask', 'mcp(*)', 'Antigravity will keep asking first, because of a rule of your own in permissions.ask: mcp(*)', 'ask'],
  ['ask', 'mcp(vibesquad_vibesquad/*)', 'Antigravity will keep asking first, because of a rule of your own in permissions.ask: mcp(vibesquad_vibesquad/*)', 'ask'],
  ['ask', AGY_RULES[2], `Antigravity will keep asking first, because of a rule of your own in permissions.ask: ${AGY_RULES[2]}`, 'ask'],
  ['deny', 'mcp(*)', 'Antigravity won’t use all of vibesquad, because of a rule of your own in permissions.deny: mcp(*)', 'blocked'],
  ['deny', 'mcp(vibesquad_vibesquad/*)', 'Antigravity won’t use all of vibesquad, because of a rule of your own in permissions.deny: mcp(vibesquad_vibesquad/*)', 'blocked'],
])('%s with %s is named, and drafts allow says Antigravity will keep asking', async (list, rule, says, drafts) => {
  made()
  writeAgy(JSON.stringify({ permissions: { [list]: ['command(*)', 'mcp(github/*)', rule] } }))
  const said = await allowAgy()
  expect(said).toContain(says)
  expect(said).not.toMatch(/command|github|Claude Code/)
  expect(JSON.parse(agyNow()).permissions[list]).toEqual(['command(*)', 'mcp(github/*)', rule])
  expect(describeIn(['antigravity'])).toEqual([{ drafts, line: says }])
})

test('a rule of the maker about something else in Antigravity is not mentioned, and a wide one in allow counts', async () => {
  made()
  writeAgy(JSON.stringify({ permissions: { ask: ['mcp(github/*)', 'mcp(vibesquad_vibesquad/submit_draft)', 'command(*)'], allow: ['mcp(vibesquad_vibesquad/*)'] } }))
  expect(describeIn(['antigravity'])[0]).toEqual({ drafts: 'allow', line: 'Antigravity may write private drafts without asking, because of rules of your own in ~/.gemini/antigravity-cli/settings.json.' })
  const said = await allowAgy()
  expect(said).toContain('The rules for that were already in ~/.gemini/antigravity-cli/settings.json.')
  expect(said).toContain('It doesn’t ask before creating a project either, because of a rule of your own: mcp(vibesquad_vibesquad/*)')
})

test('with both agents, one yes adds the rules to both files, and status says each', async () => {
  writeAgy('{"trustedWorkspaces":["/x"]}')
  const ran = await place.cli(packed, ['setup'], { extra, answers: [[add, 'y\n'], [addAgy, 'y\n'], [connect, 'n\n'], [bothQuestion, 'y\n']] })
  expect(ran, ran.stderr).toMatchObject({ code: 0, stderr: '' })
  expect(ran.stdout.split('May ')).toHaveLength(2)
  expect(ran.stdout).toContain('The rules for that are in ~/.claude/settings.json.\nClaude Code may write private drafts without asking now. Creating a project and posting still ask.\n' +
    'The rules for that are in ~/.gemini/antigravity-cli/settings.json.\nAntigravity may write private drafts without asking now. Creating a project and posting still ask.\n' +
    `To undo it: ${ASK}\n`)
  expect(JSON.parse(now())).toEqual({ permissions: { allow: RULES } })
  expect(JSON.parse(agyNow())).toEqual({ trustedWorkspaces: ['/x'], permissions: { allow: AGY_RULES } })
  expect((await place.installed(['status'])).stdout).toContain(`Claude Code may write private drafts without asking. To change that: ${ASK}\n` +
    `Antigravity may write private drafts without asking. To change that: ${ASK}\n`)
  expect(await status()).toMatchObject({ drafts: 'allow' })
  expect(JSON.parse((await place.installed(['drafts', 'ask', '--json'])).stdout)).toMatchObject({ ok: true, drafts: 'ask' })
  expect(existsSync(file)).toBe(false)
  expect(agyNow()).toBe('{"trustedWorkspaces":["/x"]}')
  expect((await place.installed(['status'])).stdout).toContain(`Claude Code asks before it writes a draft. To change that: ${ALLOW} claude\n` +
    `Antigravity asks before it writes a draft. To change that: ${ALLOW} antigravity\n`)
})

test('with only Antigravity, setup asks about its rules and never names Claude Code', async () => {
  place.set('claude-broken')
  const ran = await place.cli(packed, ['setup'], { extra, answers: [[addAgy, 'y\n'], [connect, 'n\n'], [agyQuestion, 'y\n']] })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(ran.stdout).toContain(agyQuestion)
  expect(ran.stdout).not.toContain('Claude Code')
  expect(JSON.parse(agyNow())).toEqual({ permissions: { allow: AGY_RULES } })
  expect(existsSync(file)).toBe(false)
  const said = (await place.installed(['status'])).stdout
  expect(said).toContain(`Antigravity may write private drafts without asking. To change that: ${ASK}`)
  expect(said).not.toContain('Claude Code')
})

test('with only Antigravity, an agent that runs setup is told the same question', async () => {
  place.set('claude-broken')
  const { askTheMaker } = JSON.parse((await place.cli(packed, ['setup', '--json'])).stdout)
  expect(askTheMaker.question).toBe(agyQuestion.replace(' [y/N] ', ''))
  expect(askTheMaker.next).toMatch(/ drafts allow antigravity$/)
  expect(existsSync(agyFile())).toBe(false)
})

test('a no to Claude Code asks only about Antigravity, and an agent that adds one agent later is told to allow only that one', async () => {
  const ran = await place.cli(packed, ['setup'], { extra, answers: [[add, 'n\n'], [addAgy, 'y\n'], [connect, 'n\n'], [agyQuestion, 'y\n']] })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(JSON.parse(agyNow())).toEqual({ permissions: { allow: AGY_RULES } })
  expect(existsSync(file)).toBe(false)
  // Claude Code comes later, from an agent. Antigravity has its rules, and nothing is asked about it again.
  const { askTheMaker } = JSON.parse((await place.cli(packed, ['setup', 'claude', '--json'])).stdout)
  expect(askTheMaker.question).toBe(question.replace(' [y/N] ', ''))
  expect(askTheMaker.next).toMatch(/ drafts allow claude$/)
  expect(await place.installed(['drafts', 'allow', 'claude'])).toMatchObject({ code: 0, stdout: expect.stringContaining('~/.claude/settings.json') })
  expect(JSON.parse(now())).toEqual({ permissions: { allow: RULES } })
  for (const args of [['drafts', 'allow', 'codex'], ['drafts', 'ask', 'claude'], ['drafts', 'allow', 'claude', 'antigravity']]) expect((await place.installed(args)).code, args.join()).toBe(2)
})

test('a Claude Code that was in already, without rules, isn’t asked about again when Antigravity comes', async () => {
  claudeOnly()
  expect((await place.cli(packed, ['setup'], { extra, answers: [[add, 'y\n'], [connect, 'n\n'], [question, 'n\n']] })).code).toBe(0)
  place.unset('agy-broken')
  const ran = await place.cli(packed, ['setup'], { extra, answers: [['Add vibesquad to Antigravity too? [Y/n] ', 'y\n'], [connect, 'n\n'], [agyQuestion, 'y\n']] })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(ran.stdout).not.toContain('May Claude Code')
  expect(JSON.parse(agyNow())).toEqual({ permissions: { allow: AGY_RULES } })
  expect(existsSync(file)).toBe(false)
})

test('an agent that still had the plugin from before is in the drafts question too, when setup asks to add it', async () => {
  // vibesquad's folder went away without uninstall, and Antigravity kept the plugin.
  await place.cli(packed, ['setup', 'antigravity', '--yes'])
  rmSync(place.vibesquad, { recursive: true })
  expect(place.agyPlugins()).toMatchObject([{ name: 'vibesquad' }])
  const answers: [string, string][] = [[add, 'y\n'], [addAgy, 'y\n'], [connect, 'n\n'], ['May ', 'y\n']]
  const ran = await place.cli(packed, ['setup'], { extra, answers })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(ran.stdout).toContain(bothQuestion)
  for (const name of ['Claude Code', 'Antigravity']) expect(ran.stdout).toContain(`${name} may write private drafts without asking now.`)
  expect(JSON.parse(now())).toEqual({ permissions: { allow: RULES } })
  expect(JSON.parse(agyNow())).toEqual({ permissions: { allow: AGY_RULES } })
})

test('an agent whose own rules allow drafts already is named in the question too, and a no says that it still may', async () => {
  writeAgy('{"permissions":{"allow":["mcp(*)"]}}')
  const ran = await place.cli(packed, ['setup'], { extra, answers: [[add, 'y\n'], [addAgy, 'y\n'], [connect, 'n\n'], ['May ', 'n\n']] })
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect(ran.stdout).toContain(bothQuestion)
  expect(ran.stdout).toContain('Antigravity may write private drafts without asking, because of rules of your own in ~/.gemini/antigravity-cli/settings.json.\n')
  expect(existsSync(file)).toBe(false)
  expect(agyNow()).toBe('{"permissions":{"allow":["mcp(*)"]}}')
})

test.each([['the first question', [[add, '\x03']]], ['the second question', [[add, 'y\r'], [addAgy, '\x03']]], ['Ctrl+D at the second question', [[add, 'y\r'], [addAgy, '\x04']]]] as [string, [string, string][]][])(
  'Ctrl+C or Ctrl+D at %s stops setup, and nothing is changed', async (_what, answers) => {
    const ran = await place.inTerminal(place.node, [join(packed, 'cli.mjs'), 'setup'], { answers })
    expect(ran.code, ran.stdout).toBe(0)
    // The terminal shows the ^C or ^D after it.
    expect(ran.stdout).toMatch(/\[Y\/n\] \S*\r?\nNothing was changed\.\r?\n(\^[CD]\W*)?$/)
    expect(ran.stdout).not.toContain('takes a few seconds')
    expect(existsSync(place.vibesquad)).toBe(false)
    expect(place.claudeChanges()).toEqual([])
    expect(place.agyChanges()).toEqual([])
  },
)

test('uninstall’s takeRulesOut takes ours out of both files', async () => {
  writeFileSync(file, '{"model":"opus"}')
  writeAgy('{ "trustedWorkspaces": ["/x"] }\n')
  expect((await place.cli(packed, ['setup', '--yes'])).code).toBe(0)
  expect(await place.installed(['drafts', 'allow'])).toMatchObject({ code: 0, stdout: expect.stringMatching(/claude\/settings\.json[^]*antigravity-cli\/settings\.json/) })
  expect(JSON.parse(agyNow()).permissions.allow).toEqual(AGY_RULES)
  expect(await place.installed(['uninstall', '--yes'])).toMatchObject({ code: 0, stderr: '' })
  expect(now()).toBe('{"model":"opus"}')
  expect(agyNow()).toBe('{ "trustedWorkspaces": ["/x"] }\n')
})

test('drafts allow with no agent that answers changes nothing, and makes no folder for an agent that isn’t there', async () => {
  made()
  place.set('claude-broken')
  place.set('agy-broken')
  await expect(allowIn()).rejects.toThrow('couldn’t find Claude Code or Antigravity')
  expect(existsSync(file)).toBe(false)
  expect(existsSync(join(place.home, '.gemini'))).toBe(false)
})
