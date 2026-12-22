import { cpSync, existsSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { hookLine, makeHome, pack, removeTemporaryFolders, runningIn, type Home, type Ran } from './home.ts'

let one: string
let two: string
let oneAgain: string
let updated: Home
beforeAll(async () => {
  [one, two] = await Promise.all([pack('0.1.0'), pack('0.2.0')])
  // The same version with something else in it, as when we try things before a release. It takes the place of the first.
  oneAgain = await pack('0.1.0')
  writeFileSync(join(oneAgain, 'new.txt'), 'new')
  updated = makeHome()
  await setup(one, updated)
}, 30_000)
afterAll(removeTemporaryFolders)

async function setup(from: string, at: Home) {
  const ran = await at.cli(from, ['setup', '--yes'])
  expect(ran, ran.stderr + at.log()).toMatchObject({ code: 0, stderr: '' })
}

/** Another home where version 0.1.0 is set up. */
function homeWithOne(): Home {
  const at = makeHome()
  for (const name of ['.vibesquad', '.claude']) cpSync(join(updated.home, name), join(at.home, name), { recursive: true, verbatimSymlinks: true })
  const lists = join(at.home, '.claude/plugins/lists.json')
  const inJson = (path: string) => JSON.stringify(path).slice(1, -1)
  writeFileSync(lists, readFileSync(lists, 'utf8').replaceAll(inJson(updated.home), inJson(at.home)))
  rmSync(join(at.vibesquad, 'node'))
  symlinkSync(join(at.bin, 'node'), join(at.vibesquad, 'node'))
  return at
}

/** Runs `check` for each change to the disk that a run makes. Of many copies in a row, the first and the last are enough. */
async function atEachStep(whole: Home, run: (at: Home, extra: NodeJS.ProcessEnv) => Promise<Ran>, check: (step: number, change: string) => Promise<void>, atLeast = 9) {
  const ran = await run(whole, { STOP_AT: 'never' })
  expect(ran, ran.stderr).toMatchObject({ code: 0 })
  const changes: string[] = JSON.parse(readFileSync(join(whole.root, 'stand-in/changes.json'), 'utf8'))
  const steps = changes.map((_, index) => index + 1).filter((step) => changes[step - 1] !== changes[step - 2] || changes[step - 1] !== changes[step])
  expect(steps.length).toBeGreaterThanOrEqual(atLeast)
  while (steps.length) await Promise.all(steps.splice(0, 6).map((step) => check(step, changes[step - 1])))
}

test.each([
  ['killed', 'a new version'], ['full', 'a new version'], ['killed', 'the same version again'], ['full', 'the same version again'],
])('a setup stopped at any step leaves the old version working, and the next one finishes: %s, %s', async (how, what) => {
  const [to, version] = what === 'a new version' ? [two, '0.2.0'] : [oneAgain, '0.1.0']
  const full = how === 'full'
  await atEachStep(homeWithOne(), (at, extra) => at.cli(to, ['setup', '--yes'], { extra }), async (step, change) => {
    const at = homeWithOne()
    const ran = await at.cli(to, ['setup', '--yes'], { extra: { STOP_AT: String(step), STOP_HOW: how } })
    const about = `step ${step}, ${change}: ${ran.stderr}`
    if (full) expect(ran.code === 0 || ran.stderr.includes('disk is full'), about).toBe(true)
    else expect(ran.signal, about).toBe('SIGKILL')
    expect(await at.installed(['hook', 'Stop'], { input: '{}' }), about).toMatchObject({ code: 0, stdout: '', stderr: '' })
    expect((await at.installed(['status', '--self'])).stdout, about).toMatch(/^vibesquad 0\.[12]\.0 runs\.\n$/)
    await setup(to, at)
    expect((await at.installed(['--version'])).stdout, about).toBe(`${version}\n`)
    expect(at.claudeLists().plugins, about).toMatchObject([{ version }])
    expect(readdirSync(join(at.vibesquad, 'versions')).filter((name) => name.endsWith('.new')), about).toEqual([])
  })
}, 120_000)

test.each(['killed', 'full'])('a first setup stopped at any step leaves nothing behind or can be run again: %s', async (how) => {
  await atEachStep(makeHome(), (at, extra) => at.cli(one, ['setup', '--yes'], { extra }), async (step, change) => {
    const at = makeHome()
    const ran = await at.cli(one, ['setup', '--yes'], { extra: { STOP_AT: String(step), STOP_HOW: how } })
    const about = `step ${step}, ${change}: ${ran.stderr}`
    if (how === 'full') {
      if (ran.code === 0) return
      expect(ran.stderr, about).toContain('disk is full')
      expect([existsSync(at.vibesquad), at.claudeLists()], about).toEqual([false, { marketplaces: [], plugins: [] }])
      return
    }
    expect(ran.signal, about).toBe('SIGKILL')
    // Half of them change their mind instead.
    if (step % 2) {
      await setup(one, at)
      expect((await at.installed(['--version'])).stdout, about).toBe('0.1.0\n')
      expect(at.claudeLists().plugins, about).toMatchObject([{ version: '0.1.0' }])
    } else {
      expect((await at.cli(one, ['uninstall', '--yes'])).code, about).toBe(0)
      expect([existsSync(at.vibesquad), at.claudeLists()], about).toEqual([false, { marketplaces: [], plugins: [] }])
    }
  })
}, 120_000)

test('an uninstall stopped at any step can be run again from what is left', async () => {
  await atEachStep(homeWithOne(), (at, extra) => at.installed(['uninstall', '--yes'], { extra }), async (step, change) => {
    const at = homeWithOne()
    const ran = await at.installed(['uninstall', '--yes'], { extra: { STOP_AT: String(step), STOP_HOW: 'killed' } })
    const about = `step ${step}, ${change}`
    expect(ran.signal ?? ran.code, about).toBe('SIGKILL')
    expect(await at.run('/bin/sh', ['-c', hookLine]), about)
      .toMatchObject({ code: 0, stdout: '', stderr: '' })
    const again = existsSync(at.launcher) ? await at.installed(['uninstall', '--yes']) : await at.cli(one, ['uninstall', '--yes'])
    expect(again, about).toMatchObject({ code: 0, stderr: '' })
    expect([existsSync(at.vibesquad), at.claudeLists()], about).toEqual([false, { marketplaces: [], plugins: [] }])
  })
}, 120_000)

test.each([
  ['killed', ['drafts', 'allow'], '{\n  "model": "opus"\n}\n'], ['full', ['drafts', 'allow'], '{\n  "model": "opus"\n}\n'], ['killed', ['drafts', 'allow'], null],
  ['killed', ['drafts', 'ask'], '{\n  "model": "opus"\n}\n'], ['killed', ['uninstall', '--yes'], '{\n  "model": "opus"\n}\n'], ['killed', ['uninstall', '--yes'], null],
])('Claude Code’s settings are always whole, and can be brought back: %s at any step of %j', async (how, command, text) => {
  const home = async () => {
    const at = homeWithOne()
    const file = join(at.home, '.claude/settings.json')
    if (text !== null) writeFileSync(file, text)
    if (command[1] !== 'allow') expect((await at.installed(['drafts', 'allow'])).code).toBe(0)
    return { at, file }
  }
  const whole = await home()
  await atEachStep(whole.at, (at, extra) => at.installed(command, { extra }), async (step, change) => {
    const { at, file } = await home()
    const ran = await at.installed(command, { extra: { STOP_AT: String(step), STOP_HOW: how } })
    const about = `step ${step}, ${change}: ${ran.stderr}`
    if (how === 'killed') expect(ran.signal, about).toBe('SIGKILL')
    else expect(ran.code === 0 || ran.stderr.includes('disk is full'), about).toBe(true)
    const now = existsSync(file) ? readFileSync(file, 'utf8') : null
    if (now !== text) {
      expect(JSON.parse(now!).permissions.allow, about).toHaveLength(7)
      expect(JSON.parse(now!).model, about).toBe(text === null ? undefined : 'opus')
    }
    const again = existsSync(at.launcher) ? await at.installed(['uninstall', '--yes']) : await at.cli(one, ['uninstall', '--yes'])
    expect(again, about).toMatchObject({ code: 0, stderr: '' })
    expect(existsSync(file) ? readFileSync(file, 'utf8') : null, about).toBe(text)
    expect(readdirSync(join(at.home, '.claude')).filter((name) => name.startsWith('settings.json.')), about).toEqual([])
  }, 6)
}, 120_000)

test.each(['SIGKILL', 'SIGTERM', 'SIGINT', 'SIGHUP'] as const)('a first setup that ends with %s takes npm and what it started along, and can be run again', async (signal) => {
  const place = makeHome()
  place.set('npm-takes', '600000')
  place.set('npm-has-children')
  const running = place.cli(one, ['setup', '--yes'])
  await vi.waitFor(() => expect(runningIn(place.root).length).toBeGreaterThan(1), { timeout: 30_000, interval: 50 })
  process.kill(Number(readlinkSync(join(place.vibesquad, 'setup.lock'))), signal)
  expect((await running).signal).toBe(signal)
  await vi.waitFor(() => expect(runningIn(place.root)).toEqual([]), { timeout: 10_000, interval: 50 })
  expect(place.claudeChanges()).toEqual([])
  for (const name of ['npm-takes', 'npm-has-children']) place.unset(name)
  await setup(one, place)
  expect((await place.installed(['--version'])).stdout).toBe('0.1.0\n')
}, 60_000)
