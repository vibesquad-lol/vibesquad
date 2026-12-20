import { mkdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { lastingNode } from '../src/node.ts'
import { fakeNode, liveIn, makeHome, pack, removeTemporaryFolders, type Home } from './home.ts'

vi.setConfig({ testTimeout: 30_000 })

let dist: string
let place: Home
beforeAll(async () => {
  dist = await pack()
  // The usual places on this computer can have a Node, so the launcher under test looks in a folder that isn't there.
  const launcher = join(dist, 'launcher.sh')
  const text = readFileSync(launcher, 'utf8')
  const changed = text.replace('in /opt/homebrew /usr/local /home/linuxbrew/.linuxbrew /usr;', 'in "$HOME/brew";')
  expect(changed).not.toBe(text)
  writeFileSync(launcher, changed)
})
beforeEach(() => { place = makeHome() })
afterAll(removeTemporaryFolders)

const find = (PATH: string, running = '') => place.run('/bin/sh', [join(dist, 'launcher.sh'), 'find-node', running], { extra: { PATH } })
test('the launcher finds Node 22+ when PATH has none or an old one: nvm, fnm, Homebrew', async () => {
  const oldFolder = join(place.root, 'old')
  fakeNode(join(oldFolder, 'node'), '18.19.0')
  for (const [folder, inside] of [
    ['.nvm/versions/node', 'bin/node'],
    ['.local/share/fnm/node-versions', 'installation/bin/node'],
    ['Library/Application Support/fnm/node-versions', 'installation/bin/node'],
  ]) {
    for (const version of ['20.9.0', '22.9.0', '22.10.1', '9.11.2']) fakeNode(join(place.home, folder, `v${version}`, inside), version)
    for (const path of [place.pathWithoutNode, `${oldFolder}:${place.pathWithoutNode}`]) {
      expect(await find(path)).toMatchObject({ code: 0, stdout: `${join(place.home, folder, 'v22.10.1', inside)}\n` })
    }
    rmSync(join(place.home, folder), { recursive: true })
  }
  const brewed = fakeNode(join(place.home, 'brew/opt/node@22/bin/node'), '22.20.0')
  expect((await find(`${oldFolder}:${place.pathWithoutNode}`)).stdout).toBe(`${brewed}\n`)
})

test('a path that will be gone after an update is not the one remembered', async () => {
  const inCellar = fakeNode(join(place.home, 'brew/Cellar/node/26.1.0_2/bin/node'), '26.1.0')
  const lasting = fakeNode(join(place.home, 'brew/opt/node/bin/node'), '26.1.0')
  expect((await find(place.pathWithoutNode, inCellar)).stdout).toBe(`${lasting}\n`)

  const inNpx = fakeNode(join(place.root, '_npx/1/node_modules/node/bin/node'), '24.0.0')
  expect((await find(place.pathWithoutNode, inNpx)).stdout).toBe(`${lasting}\n`)
})

test('with no usable Node, setup says which version it needs and what it found', async () => {
  liveIn(place, vi.stubEnv)
  vi.stubEnv('PATH', place.pathWithoutNode)
  const launcher = join(dist, 'launcher.sh')
  const running = fakeNode(join(place.root, 'old/node'), '18.19.0')
  try {
    expect(() => lastingNode(running, launcher)).toThrow('VibeSquad needs Node 22 or newer. This computer has 18.19.0. Get the newest from https://nodejs.org')
    fakeNode(join(place.home, '.nvm/versions/node/v20.9.0/bin/node'), '20.9.0')
    expect(() => lastingNode(running, launcher)).toThrow('This computer has 18.19.0 and 20.9.0.')
    expect(() => lastingNode(join(place.root, 'gone'), launcher)).toThrow('This computer has 20.9.0.')
  } finally {
    vi.unstubAllEnvs()
  }
})

test('the launcher remembers the Node it found and looks again when that one is gone', async () => {
  expect((await place.cli(dist, ['setup', '--yes'])).code).toBe(0)
  const link = join(place.vibesquad, 'node')
  expect(readlinkSync(link)).toBe(join(place.bin, 'node'))
  // Claude Code can be started with another path than a terminal has.
  expect(await place.installed(['--version'], { extra: { PATH: place.pathWithoutNode } })).toMatchObject({ code: 0, stdout: '0.1.0\n' })

  rmSync(link)
  symlinkSync(join(place.root, 'gone'), link)
  expect((await place.installed(['--version'], { extra: { PATH: place.pathWithoutNode } })).code).toBe(1)
  const other = fakeNode(join(place.home, '.nvm/versions/node/v24.1.0/bin/node'), '24.1.0', true)
  expect(await place.installed(['--version'], { extra: { PATH: place.pathWithoutNode } })).toMatchObject({ code: 0, stdout: '0.1.0\n' })
  expect(readlinkSync(link)).toBe(other)
})

test('a remembered Node that no longer starts is looked for again, for a hook too', async () => {
  expect((await place.cli(dist, ['setup', '--yes'])).code).toBe(0)
  const link = join(place.vibesquad, 'node')
  const other = fakeNode(join(place.home, '.nvm/versions/node/v24.1.0/bin/node'), '24.1.0', true)
  const broken = fakeNode(join(place.root, 'broken/node'), '24.0.0')
  writeFileSync(broken, '#!/bin/sh\nkill -ABRT $$\n')
  const tooOld = fakeNode(join(place.root, 'old/node'), '18.19.0')
  for (const remembered of [broken, tooOld]) {
    for (const args of [['hook', 'Stop'], ['--version']]) {
      rmSync(link)
      symlinkSync(remembered, link)
      const ran = await place.installed(args, { extra: { PATH: place.pathWithoutNode }, input: '{}' })
      expect(ran).toMatchObject({ code: 0, stdout: args[0] === 'hook' ? '' : '0.1.0\n', stderr: '' })
      expect(readlinkSync(link)).toBe(other)
    }
  }
})

test('a hook looks in the usual places before the path, and does not remember a Node it only found on the path', async () => {
  expect((await place.cli(dist, ['setup', '--yes'])).code).toBe(0)
  // Says what it was run by, as a hook's answer would.
  const program = join(place.vibesquad, 'versions/0.1.0/hook.mjs')
  writeFileSync(program, 'console.log(process.env.FOUND)')
  const link = join(place.vibesquad, 'node')
  rmSync(link)
  const inProject = fakeNode(join(place.home, 'project/tools/node'), '24.0.0', true)
  const says = (path: string, text: string) => writeFileSync(path, readFileSync(path, 'utf8').replace(/\nexec /, `\nFOUND=${text} exec `))
  says(inProject, 'project')
  const PATH = `${join(inProject, '..')}:${place.pathWithoutNode}`
  expect((await place.installed(['hook', 'Stop'], { extra: { PATH } })).stdout).toBe('project\n')
  expect(() => readlinkSync(link)).toThrow('ENOENT')
  const usual = fakeNode(join(place.home, 'brew/bin/node'), '23.0.0', true)
  says(usual, 'usual')
  expect((await place.installed(['hook', 'Stop'], { extra: { PATH } })).stdout).toBe('usual\n')
  expect(readlinkSync(link)).toBe(usual)
})

test('what a project sets for Node does not reach the helper', async () => {
  expect((await place.cli(dist, ['setup', '--yes'])).code).toBe(0)
  for (const program of ['cli.mjs', 'hook.mjs']) {
    writeFileSync(join(place.vibesquad, 'versions/0.1.0', program),
      "console.log(Object.keys(process.env).filter((name) => /^(NODE|OPENSSL)_/.test(name)).sort().join())")
  }
  const extra = {
    NODE_OPTIONS: `--require ${join(place.root, 'gone.cjs')}`, NODE_PATH: place.root, NODE_TLS_REJECT_UNAUTHORIZED: '0', NODE_DEBUG: 'http',
    NODE_DEBUG_NATIVE: 'http', NODE_V8_COVERAGE: join(place.root, 'coverage'), NODE_COMPILE_CACHE: join(place.root, 'cache'),
    NODE_REDIRECT_WARNINGS: join(place.root, 'warnings'), OPENSSL_CONF: join(place.root, 'openssl.cnf'), OPENSSL_MODULES: place.root,
    // These are how some workplaces reach the internet at all.
    NODE_EXTRA_CA_CERTS: join(place.root, 'work.pem'), NODE_USE_ENV_PROXY: '1',
  }
  for (const args of [['hook', 'Stop'], ['status']]) {
    expect(await place.installed(args, { extra })).toMatchObject({ code: 0, stdout: 'NODE_EXTRA_CA_CERTS,NODE_USE_ENV_PROXY\n' })
  }
})

test('the launcher works through a link to it', async () => {
  expect((await place.cli(dist, ['setup', '--yes'])).code).toBe(0)
  const bin = join(place.home, 'my tools')
  mkdirSync(bin)
  symlinkSync('../.vibesquad/bin/vibesquad', join(bin, 'one'))
  symlinkSync(join(bin, 'one'), join(bin, 'two'))
  for (const name of ['one', 'two']) expect(await place.run(join(bin, name), ['--version'])).toMatchObject({ code: 0, stdout: '0.1.0\n' })
  expect((await place.run(join(bin, 'two'), ['uninstall', '--yes'])).code).toBe(0)
})

test('a launcher that is not in our folder does nothing', async () => {
  const copy = join(place.root, 'elsewhere/bin/vibesquad')
  mkdirSync(join(copy, '..'), { recursive: true })
  writeFileSync(copy, readFileSync(join(dist, 'launcher.sh')), { mode: 0o755 })
  expect(await place.run(copy, ['uninstall', '--yes'])).toMatchObject({ code: 1, stderr: expect.stringContaining('.vibesquad') })
  expect(await place.run(copy, ['hook', 'Stop'])).toMatchObject({ code: 0, stdout: '', stderr: '' })
})
