import {
  chmodSync, cpSync, existsSync, lutimesSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { readKey, saveKey } from '../src/keys.ts'
import { uninstall } from '../src/uninstall.ts'
import { git, listing, liveIn, makeHome, pack, projectId, quote, removeTemporaryFolders, type Home } from './home.ts'

vi.mock(import('node:child_process'), async (original) => (await import('./no-real-security.ts')).withoutRealSecurity(await original()))

const key = `vsk_${'a1-_'.repeat(10)}xyz`
const PLUGIN = 'vibesquad@vibesquad'
const RELOAD_CLAUDE = 'If Claude Code is open, type /reload-plugins in it.'
const RELOAD_AGY = 'If Antigravity is open, quit it and start it again.'
const OFF = `vibesquad is off this computer.\n${RELOAD_CLAUDE}\n${RELOAD_AGY}\n`
const LEFT_IN_AGY = 'The plugin in Antigravity. To remove it, run: agy plugin uninstall vibesquad'

let one: string
let two: string
let place: Home
vi.setConfig({ testTimeout: 60_000 })
beforeAll(async () => { [one, two] = await Promise.all([pack('0.1.0'), pack('0.2.0')]) })
beforeEach(() => { place = makeHome() })
afterAll(removeTemporaryFolders)

const setup = async (from = one) => {
  const ran = await place.cli(from, ['setup', '--yes'])
  expect(ran, ran.stderr + place.log()).toMatchObject({ code: 0, stderr: '' })
}

function saveKeyFile(address = '127.0.0.1_9') {
  mkdirSync(join(place.vibesquad, 'keys'), { recursive: true, mode: 0o700 })
  writeFileSync(join(place.vibesquad, 'keys', address), key, { mode: 0o600 })
}

/** A repo that `linkProject` would have linked. */
function linkRepo(id: string): string {
  const repo = join(place.home, `repo ${id}'s "work"`)
  mkdirSync(repo)
  git('init', '-q', repo)
  git('-C', repo, 'config', '--local', 'vibesquad.project', id)
  mkdirSync(join(place.vibesquad, 'projects', id), { recursive: true })
  writeFileSync(join(place.vibesquad, 'projects', id, 'project.json'), JSON.stringify({ id, folders: [repo, join(place.home, 'gone')] }))
  return repo
}

/** The `computer` function, as far as uninstall uses it. */
async function server(status = 200, wait = 0) {
  const asked: { method?: string; url?: string; authorization?: string }[] = []
  const listener = createServer(({ method, url, headers }, response) => {
    asked.push({ method, url, authorization: headers.authorization })
    setTimeout(() => response.writeHead(status, { 'content-type': 'application/json' }).end('{"disconnected":true}'), wait)
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => listener.once('listening', resolve))
  const { port } = listener.address() as AddressInfo
  return { asked, port, close: () => new Promise((resolve) => listener.close(resolve)) }
}

test('uninstall disconnects the computer, then removes the key, drafts, pictures, vibesquad.project in each repo, the plugin and ~/.vibesquad', async () => {
  writeFileSync(join(place.home, 'before.txt'), 'mine')
  mkdirSync(join(place.home, '.claude/plugins'), { recursive: true })
  mkdirSync(join(place.home, '.gemini/config/plugins'), { recursive: true })
  const before = listing(place.home)
  await setup()
  saveKeyFile()
  const repos = [linkRepo(projectId('01')), linkRepo(projectId('02'))]
  writeFileSync(join(place.vibesquad, `projects/${projectId('01')}/draft.json`), '{}')
  writeFileSync(join(place.vibesquad, 'voice.txt'), '- Short')
  writeFileSync(join(place.vibesquad, 'voice.txt.new'), '')
  symlinkSync('999999', join(place.vibesquad, 'voice.lock'))
  writeFileSync(join(place.vibesquad, `projects/${projectId('01')}/picture.webp`), 'picture')
  const { asked, port, close } = await server()
  saveKeyFile(`127.0.0.1_${port}`)

  // From inside the folder that goes away, and as if a git hook had started it.
  const ran = await place.installed(['uninstall', '--yes'], {
    cwd: join(place.vibesquad, 'current'), extra: { VIBESQUAD_API: `http://127.0.0.1:${port}`, GIT_DIR: join(place.root, 'elsewhere') },
  })
  await close()
  expect(ran).toMatchObject({ code: 0, stderr: '', stdout: OFF })
  expect(asked).toEqual([{ method: 'DELETE', url: '/functions/v1/computer/me', authorization: `Bearer ${key}` }])
  for (const repo of repos) {
    expect(readFileSync(join(repo, '.git/config'), 'utf8')).not.toContain('project')
    rmSync(repo, { recursive: true })
  }
  expect(place.claudeLists()).toEqual({ marketplaces: [], plugins: [] })
  rmSync(join(place.home, '.claude/plugins/lists.json'))
  rmSync(join(place.home, '.claude/plugins/cache'), { recursive: true, force: true })
  expect(listing(place.home)).toEqual(before)

  for (const { name, args, env } of place.calls()) expect(JSON.stringify({ args, env }), name).not.toContain(key)
  expect(ran.stdout).not.toContain(key)
})

test('uninstall with no internet still cleans up, and says to disconnect the computer in Settings', async () => {
  await setup()
  saveKeyFile()
  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran).toMatchObject({ code: 1, stderr: '' })
  expect(ran.stdout).toBe('Most of vibesquad is gone. This is left:\n\nThis computer on your account. To disconnect it, go to Settings: https://vibesquad.lol/settings\n')
  expect(existsSync(place.vibesquad)).toBe(false)
  expect(place.claudeLists()).toEqual({ marketplaces: [], plugins: [] })
})

test('a computer that was disconnected in Settings already is no problem', async () => {
  await setup()
  const { port, close } = await server(401)
  saveKeyFile(`127.0.0.1_${port}`)
  expect((await place.installed(['uninstall', '--yes'], { extra: { VIBESQUAD_API: `http://127.0.0.1:${port}` } })).code).toBe(0)
  await close()
})

test('uninstall keeps going when a step fails, and says what is left and how to remove it', async () => {
  await setup()
  const repo = linkRepo(projectId('01'))
  writeFileSync(join(repo, '.git/config.lock'), '')
  place.set('claude-refuses')
  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran.code).toBe(1)
  expect(ran.stdout).toContain(`git -C ~/${quote(repo.slice(place.home.length + 1))} config --unset-all vibesquad.project`)
  expect(ran.stdout).toContain(`claude plugin uninstall ${PLUGIN}`)
  expect(ran.stdout).toContain('claude plugin marketplace remove vibesquad')
  expect(ran.stdout).not.toContain('is off this computer')
  expect(existsSync(place.vibesquad)).toBe(false)

  place.unset('claude-refuses')
  // vibesquad is in Claude Code only by now.
  expect((await place.cli(one, ['uninstall', '--yes'])).stdout).toBe(`vibesquad is off this computer.\n${RELOAD_CLAUDE}\n`)
  expect((await place.cli(one, ['uninstall', '--yes'])).stdout).toBe("vibesquad isn't on this computer.\n")
})

test('uninstall without a terminal needs --yes', async () => {
  await setup()
  const before = listing(place.home)
  const ran = await place.installed(['uninstall'])
  expect(ran.code).toBe(1)
  expect(ran.stdout).toContain('run it again with --yes')
  expect(listing(place.home)).toEqual(before)
})

test('uninstall leaves someone’s own ~/.vibesquad alone, also when its names look like ours', async () => {
  for (const folder of ['bin', 'projects/novel', 'versions/1.2.3', 'keys']) mkdirSync(join(place.vibesquad, folder), { recursive: true })
  for (const file of ['bin/vibesquad', 'node', 'current', 'log', 'projects/novel/chapter.txt', 'versions/1.2.3/cli.mjs', 'keys/house']) {
    writeFileSync(join(place.vibesquad, file), 'mine')
  }
  const before = listing(place.home)
  const ran = await place.cli(one, ['uninstall', '--yes'])
  expect(ran).toMatchObject({ code: 0, stdout: "vibesquad isn't on this computer. What is at ~/.vibesquad is something else, so it was left alone.\n" })
  expect(listing(place.home)).toEqual(before)
})

test('uninstall deletes only what vibesquad made, names the rest, and never says to delete all of it', async () => {
  await setup()
  const outside = join(place.root, 'outside')
  mkdirSync(outside)
  writeFileSync(join(outside, 'cli.mjs'), 'mine')
  mkdirSync(join(place.vibesquad, 'versions/notes'))
  writeFileSync(join(place.vibesquad, 'versions/notes/idea.txt'), 'mine')
  writeFileSync(join(place.vibesquad, 'recipes.txt'), 'soup')
  writeFileSync(join(place.vibesquad, 'bin/mine.sh'), 'mine')
  symlinkSync(outside, join(place.vibesquad, 'versions/9.9.9'))
  symlinkSync(outside, join(place.vibesquad, 'keys'))
  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran).toMatchObject({ code: 1, stderr: '' })
  expect(ran.stdout).toContain("aren't vibesquad's: bin/mine.sh, keys, recipes.txt, versions/9.9.9, versions/notes")
  expect(ran.stdout).not.toMatch(/rm -r|is off this computer/)
  expect(Object.keys(listing(place.vibesquad)).sort()).toEqual(['bin', 'bin/mine.sh', 'keys', 'recipes.txt', 'versions', 'versions/9.9.9', 'versions/notes', 'versions/notes/idea.txt'])
  expect(readFileSync(join(outside, 'cli.mjs'), 'utf8')).toBe('mine')
  expect((await place.cli(one, ['uninstall', '--yes'])).stdout).toContain('it was left alone')
})

test('a ~/.vibesquad that is a link to another folder works, and uninstall empties that folder', async () => {
  const real = join(place.root, 'another disk')
  mkdirSync(real)
  symlinkSync(real, place.vibesquad)
  await setup()
  expect((await place.installed(['--version'])).stdout).toBe('0.1.0\n')
  expect(await place.installed(['uninstall', '--yes'])).toMatchObject({ code: 0, stderr: '', stdout: expect.stringContaining('is off this computer') })
  expect(readdirSync(real)).toEqual([])
  expect(readlinkSync(place.vibesquad)).toBe(real)
})

test('a folder that cannot be written to does not stop the rest, and the command it gives finishes the job', async () => {
  await setup()
  chmodSync(place.vibesquad, 0o500)
  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran.code).toBe(1)
  expect(place.claudeLists().plugins).toEqual([])
  const command = /To finish, run: (.*)/.exec(ran.stdout)?.[1]
  expect(command).toBe('chmod u+w ~/.vibesquad && ~/.vibesquad/bin/vibesquad uninstall')
  expect(await place.run('/bin/sh', ['-c', `${command} --yes`])).toMatchObject({ code: 0, stderr: '' })
  expect(existsSync(place.vibesquad)).toBe(false)
})

test('a version that cannot be deleted keeps the launcher, so the command it gives still works', async () => {
  await setup()
  const stuck = join(place.vibesquad, 'versions/0.1.0/node_modules/sharp')
  chmodSync(stuck, 0o500)
  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran.code).toBe(1)
  expect(ran.stdout).not.toContain('is off this computer')
  const command = /To finish, run: (.*)/.exec(ran.stdout)?.[1]
  expect(await place.run('/bin/sh', ['-c', `${command} --yes`])).toMatchObject({ code: 0, stderr: '' })
  expect(existsSync(place.vibesquad)).toBe(false)
})

test('uninstall does not believe Claude Code when it says the plugin is gone and it is not', async () => {
  await setup()
  place.set('claude-pretends')
  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran.code).toBe(1)
  expect(ran.stdout).toContain(`claude plugin uninstall ${PLUGIN}`)
  expect(ran.stdout).toContain('claude plugin marketplace remove vibesquad')
  expect(ran.stdout).not.toContain('is off this computer')
  expect(existsSync(place.vibesquad)).toBe(false)
})

test('uninstall says so when Claude Code does not answer', async () => {
  // A claude that isn't there at all is said only when there is no Antigravity either.
  place.set('agy-broken')
  for (const problem of ['claude-broken', 'claude-lists-nothing']) {
    await setup()
    place.set(problem)
    const ran = await place.installed(['uninstall', '--yes'])
    expect(ran.code).toBe(1)
    expect(ran.stdout).toContain("The plugin in Claude Code, because Claude Code didn't answer.")
    place.unset(problem)
  }
})

test('uninstall stops when another setup is still running', async () => {
  await setup()
  saveKeyFile()
  const lock = join(place.vibesquad, 'setup.lock')
  symlinkSync(String(process.pid), lock)
  // FAST_CLOCK runs the helper's clock 1000 times fast from its start, so a lock made now looks 30 minutes old, and is
  // cleared as left behind, about 2 real seconds later. A slow start on a busy computer reached that before the 10 minutes
  // of waiting were up. Dated a day ahead, the lock stays fresh for a minute and a half of real time.
  const ahead = new Date(Date.now() + 24 * 60 * 60_000)
  lutimesSync(lock, ahead, ahead)
  const before = listing(place.home)
  const ran = await place.installed(['uninstall', '--yes'], { extra: { FAST_CLOCK: 'yes' } })
  expect(ran.code).toBe(1)
  expect(ran.stderr).toContain('still being set up or removed in another window, so nothing was changed here')
  expect(listing(place.home)).toEqual(before)
})

test.each(['a folder', 'a link to a folder'])('setup and uninstall beside each other take turns, in both orders, with %s', async (kind) => {
  // Claude Code on its own: a setup decides on its agents before it waits for the other window.
  place.set('agy-broken')
  if (kind !== 'a folder') {
    mkdirSync(join(place.root, 'another disk'))
    symlinkSync(join(place.root, 'another disk'), place.vibesquad)
  }
  const isLocked = async () => {
    while (!existsSync(place.vibesquad) || !readdirSync(place.vibesquad).includes('setup.lock')) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  place.set('npm-takes', '500')
  const first = place.cli(one, ['setup', '--yes'])
  await isLocked()
  const second = place.cli(one, ['uninstall', '--yes'])
  expect(await first).toMatchObject({ code: 0, stderr: '' })
  expect(await second).toMatchObject({ code: 0, stderr: '', stdout: expect.stringContaining('in another window') })
  expect(existsSync(place.vibesquad) ? readdirSync(place.vibesquad) : []).toEqual([])
  expect(place.claudeLists()).toEqual({ marketplaces: [], plugins: [] })
  place.unset('npm-takes')

  await setup(one)
  const third = place.installed(['uninstall', '--yes'], { extra: { SLOW_DELETES: 'yes' } })
  await isLocked()
  const fourth = place.cli(two, ['setup', '--yes'])
  expect(await third).toMatchObject({ code: 0, stderr: '' })
  expect(await fourth).toMatchObject({ code: 0, stderr: '', stdout: expect.stringContaining('in another window') })
  expect(await place.installed(['status', '--self'])).toMatchObject({ code: 0, stdout: 'vibesquad 0.2.0 runs.\n' })
  expect(place.claudeLists().plugins).toMatchObject([{ version: '0.2.0' }])
  expect(readdirSync(place.vibesquad).sort()).toEqual(['.made-by-vibesquad', 'bin', 'connect.json', 'current', 'desk.json', 'log', 'node', 'projects', 'versions'])
})

test('a project folder that is no longer a repo is not reported, and another repo’s setting stays', async () => {
  await setup()
  const gone = linkRepo(projectId('01'))
  rmSync(join(gone, '.git'), { recursive: true })
  const moved = linkRepo(projectId('02'))
  git('-C', moved, 'config', '--local', 'vibesquad.project', 'other')
  expect(await place.installed(['uninstall', '--yes'])).toMatchObject({ code: 0, stderr: '' })
  expect(git('-C', moved, 'config', 'vibesquad.project')).toBe('other\n')
})

test('the key is not sent to a proxy when the address is this computer', async () => {
  await setup()
  const { asked, port, close } = await server()
  const proxy = await server()
  saveKeyFile(`127.0.0.1_${port}`)
  const address = `http://127.0.0.1:${proxy.port}`
  const ran = await place.installed(['uninstall', '--yes'], {
    extra: { VIBESQUAD_API: `http://127.0.0.1:${port}`, NODE_USE_ENV_PROXY: '1', HTTP_PROXY: address, http_proxy: address, HTTPS_PROXY: address },
  })
  await Promise.all([close(), proxy.close()])
  expect(ran).toMatchObject({ code: 0, stderr: '' })
  expect([asked.length, proxy.asked.length]).toEqual([1, 0])
})

test('the keychain and the key files are each emptied when the other cannot be, and each is reported', async () => {
  await setup()
  liveIn(place, vi.stubEnv)
  vi.stubEnv('VIBESQUAD_KEY_STORE', undefined)
  const mac = { platform: 'darwin', security: place.security } as const
  const said: string[] = []
  const talk = { say: (line: string) => void said.push(line) }
  try {
    saveKey(key, mac)
    saveKeyFile()
    chmodSync(join(place.vibesquad, 'keys'), 0o500)
    const stuck = await uninstall(talk, mac)
    chmodSync(join(place.vibesquad, 'keys'), 0o700)
    expect(stuck?.ok).toBe(false)
    expect(stuck?.left.join()).toContain('~/.vibesquad/keys')
    expect(stuck?.left.join()).not.toContain('Keychain Access')
    rmSync(join(place.vibesquad, 'keys'), { recursive: true })
    expect(readKey(mac)).toBeNull()

    saveKey(key, mac)
    saveKeyFile()
    place.set('keychain-locked')
    const locked = await uninstall(talk, mac)
    expect(locked?.left.join()).toContain('Keychain Access')
    expect(existsSync(join(place.vibesquad, 'keys'))).toBe(false)
    place.unset('keychain-locked')
    expect(readKey(mac)).toBe(key)
    expect(said.join()).not.toContain('is off this computer')
  } finally {
    vi.unstubAllEnvs()
  }
})

test('at a terminal, uninstall names the drafts that were never sent, and only yes is a yes', async () => {
  await setup()
  const extra = { AT_A_TERMINAL: 'yes' }
  const ask = (input: string) => place.installed(['uninstall'], { extra, input })
  mkdirSync(join(place.vibesquad, `projects/${projectId('01')}`))
  writeFileSync(join(place.vibesquad, `projects/${projectId('01')}/draft.json`), '{}')
  for (const input of ['\n', 'n\n', '\x03', '']) {
    const ran = await ask(input)
    expect(ran.stdout).toContain('You have 1 draft that was never sent, or not all of it. It will be gone.')
    expect(ran.stdout).toContain('Take vibesquad off this computer? [y/N] ')
    expect(ran.stdout.replaceAll('\n', ' ')).toContain('Your posts, projects and drafts on vibesquad stay, and everyone who can see them now still can. Drafts that your agent wrote still go seven days after their last change.')
    expect(ran.stdout).toContain('This takes the vibesquad plugin out of Claude Code and Antigravity, deletes the helper and everything it saved here, and\ndisconnects this computer from your account.')
    expect(ran).toMatchObject({ code: 0, stdout: expect.stringMatching(/Nothing was changed\.\n$/) })
  }
  expect(existsSync(join(place.vibesquad, `projects/${projectId('01')}/draft.json`))).toBe(true)
  mkdirSync(join(place.vibesquad, `projects/${projectId('02')}`))
  writeFileSync(join(place.vibesquad, `projects/${projectId('02')}/draft.json`), '{}')
  // Words that were added without internet, and words that were kept to give back.
  const sent = { id: 'a', headline: 'Two', body: '', pictures: [], removed: [], tried: [], site: { headline: 'Two', body: '' } }
  for (const [name, file, saved] of [
    ['03', 'sent.json', { ...sent, headline: 'Three' }], ['04', 'not-sent.json', { words: [{ headline: 'Four', body: '' }] }], ['05', 'sent.json', sent],
  ] as const) {
    mkdirSync(join(place.vibesquad, `projects/${projectId(name)}`))
    writeFileSync(join(place.vibesquad, `projects/${projectId(name)}/${file}`), JSON.stringify(saved))
  }
  const ran = await ask('y\n')
  expect(ran.stdout).toContain('You have 4 drafts that were never sent, or not all of them. They will be gone.')
  expect(ran).toMatchObject({ code: 0, stdout: expect.stringContaining('is off this computer') })
})

test.each(['bin', 'versions', 'projects', 'keys'])('uninstall never goes through a link: %s', async (name) => {
  await setup()
  const outside = join(place.root, 'outside')
  const repo = linkRepo(projectId('01'))
  saveKeyFile()
  cpSync(join(place.vibesquad, name), outside, { recursive: true, verbatimSymlinks: true })
  for (const folder of ['1.2.3', projectId('02')]) {
    mkdirSync(join(outside, folder))
    writeFileSync(join(outside, folder, 'thesis'), 'mine')
  }
  writeFileSync(join(outside, 'vibesquad'), 'mine')
  rmSync(join(place.vibesquad, name), { recursive: true })
  symlinkSync(outside, join(place.vibesquad, name))
  const before = listing(outside)

  const ran = await place.cli(one, ['uninstall', '--yes'])
  expect(ran).toMatchObject({ code: 1, stderr: '' })
  expect(ran.stdout).toContain(`~/.vibesquad, because it has things in it that aren't vibesquad's: ${name}\n`)
  expect(listing(outside)).toEqual(before)
  expect(listing(place.vibesquad)).toEqual({ [name]: `link to ${outside}` })
  // The list of projects is in the linked folder, and that one isn't ours to read.
  expect(readFileSync(join(repo, '.git/config'), 'utf8').includes('vibesquad')).toBe(name === 'projects')
})

test('a link inside projects is left, and so is what it goes to', async () => {
  await setup()
  const outside = join(place.root, 'outside')
  const repo = linkRepo(projectId('01'))
  renameSync(join(place.vibesquad, 'projects', projectId('01')), outside)
  symlinkSync(outside, join(place.vibesquad, 'projects', projectId('01')))
  writeFileSync(join(outside, 'draft.json'), 'mine')
  const before = listing(outside)
  expect((await place.installed(['uninstall'], { extra: { AT_A_TERMINAL: 'yes' }, input: 'n\n' })).stdout).not.toContain('never sent')
  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran).toMatchObject({ code: 1, stdout: expect.stringContaining(`aren't vibesquad's: projects/${projectId('01')}`) })
  expect(listing(outside)).toEqual(before)
  expect(readFileSync(join(repo, '.git/config'), 'utf8')).toContain('vibesquad')
})

test('only projects of ours are deleted from projects', async () => {
  await setup()
  mkdirSync(join(place.vibesquad, 'projects', projectId('01')))
  for (const name of ['novel', projectId('0A'), `${projectId('02')}.old`]) {
    mkdirSync(join(place.vibesquad, 'projects', name))
    writeFileSync(join(place.vibesquad, 'projects', name, 'draft.json'), 'mine')
  }
  writeFileSync(join(place.vibesquad, 'projects/notes.txt'), 'mine')
  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran.code).toBe(1)
  for (const name of ['novel', projectId('0A'), `${projectId('02')}.old`, 'notes.txt']) {
    expect(ran.stdout).toContain(`projects/${name}`)
    expect(existsSync(join(place.vibesquad, 'projects', name))).toBe(true)
  }
  expect(readdirSync(join(place.vibesquad, 'projects'))).toHaveLength(4)
  expect(readdirSync(place.vibesquad)).toEqual(['projects'])
})

test('only key files of ours are deleted from keys, and the rest is named', async () => {
  await setup()
  saveKeyFile()
  saveKeyFile('127.0.0.1_45331.new')
  const keys = join(place.vibesquad, 'keys')
  writeFileSync(join(keys, 'house'), 'mine')
  mkdirSync(join(keys, '127.0.0.1_8'))
  writeFileSync(join(keys, '127.0.0.1_8/mine'), 'mine')
  symlinkSync(join(keys, 'house'), join(keys, '127.0.0.1_7'))
  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran.code).toBe(1)
  expect(ran.stdout).toContain("aren't vibesquad's: keys/127.0.0.1_7, keys/127.0.0.1_8, keys/house")
  expect(ran.stdout).not.toContain('The key in')
  expect(readdirSync(keys).sort()).toEqual(['127.0.0.1_7', '127.0.0.1_8', 'house'])
  expect(readFileSync(join(keys, 'house'), 'utf8')).toBe('mine')
  expect(readdirSync(place.vibesquad)).toEqual(['keys'])
})

test('a second uninstall also finds our marketplace entry without the plugin', async () => {
  await setup()
  place.set('claude-refuses-to', 'marketplace remove')
  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran).toMatchObject({ code: 1, stdout: expect.stringContaining('claude plugin marketplace remove vibesquad') })
  expect(place.claudeLists()).toMatchObject({ marketplaces: [{ name: 'vibesquad' }], plugins: [] })
  expect(await place.cli(one, ['uninstall', '--yes'])).toMatchObject({ code: 1, stdout: expect.stringContaining('claude plugin marketplace remove vibesquad') })
  place.unset('claude-refuses-to')
  expect(await place.cli(one, ['uninstall', '--yes'])).toMatchObject({ code: 0, stdout: OFF })
  expect(place.claudeLists().marketplaces).toEqual([])
})

test('a plugin copy that cannot be deleted is named, and the marketplace entry still goes', async () => {
  await setup()
  const copies = join(place.home, '.claude/plugins/cache/vibesquad')
  chmodSync(copies, 0o500)
  const ran = await place.installed(['uninstall', '--yes'])
  chmodSync(copies, 0o700)
  expect(ran.code).toBe(1)
  expect(ran.stdout).toContain("Claude Code's copy of the plugin, in ~/.claude/plugins/cache/vibesquad.")
  expect(ran.stdout).not.toMatch(/claude plugin|rm -r/)
  expect(place.claudeLists()).toEqual({ marketplaces: [], plugins: [] })
  expect(existsSync(place.vibesquad)).toBe(false)
})

/** What is left when an uninstall is stopped after its last version is gone. The desk was stopped first. */
async function almostGone() {
  await setup()
  const desk = join(place.vibesquad, 'desk.json')
  if (existsSync(desk)) process.kill(JSON.parse(readFileSync(desk, 'utf8')).pid, 'SIGKILL')
  for (const name of ['projects', 'log', 'current', 'versions', 'desk.json', 'connect.json']) rmSync(join(place.vibesquad, name), { recursive: true, force: true })
}

test('the launcher finishes an uninstall, and says what is still in Claude Code', async () => {
  place.set('agy-broken')
  await almostGone()
  const lists = place.claudeLists()
  let ran = await place.installed(['uninstall', '--yes'])
  expect(ran).toMatchObject({ code: 1, stderr: '' })
  expect(ran.stdout).toContain(`claude plugin uninstall ${PLUGIN}`)
  expect(ran.stdout).toContain('claude plugin marketplace remove vibesquad')
  expect(ran.stdout).not.toContain('is off this computer')
  expect(existsSync(place.vibesquad)).toBe(false)

  place.setClaudeLists({ ...lists, plugins: [] })
  await almostGone()
  place.setClaudeLists({ ...lists, plugins: [] })
  ran = await place.installed(['uninstall', '--yes'])
  expect(ran).toMatchObject({ code: 1, stdout: expect.stringContaining('claude plugin marketplace remove vibesquad') })
  expect(ran.stdout).not.toContain('claude plugin uninstall')

  await almostGone()
  place.set('claude-broken')
  ran = await place.installed(['uninstall', '--yes'])
  expect(ran).toMatchObject({ code: 1, stdout: expect.stringContaining("Claude Code didn't answer") })
  expect(ran.stdout).not.toContain('is off this computer')
  place.unset('claude-broken')

  await almostGone()
  const theirs = { name: 'vibesquad', source: 'github', repo: 'someone/vibesquad' }
  place.setClaudeLists({ marketplaces: [theirs], plugins: [{ id: PLUGIN, scope: 'user', readFromFolder: '/elsewhere/vibesquad' }] })
  expect(await place.installed(['uninstall', '--yes'])).toEqual({ code: 0, signal: null, stderr: '', stdout: `vibesquad is off this computer.\n${RELOAD_CLAUDE}\n` })
})

test.for(['bin', 'versions', 'projects', 'keys', 'log', 'node'])('the launcher never goes through a link when it finishes an uninstall: %s', async (name) => {
  const outside = join(place.root, 'outside')
  mkdirSync(join(outside, '1.2.3'), { recursive: true })
  place.set('agy-broken')
  await almostGone()
  place.setClaudeLists({ marketplaces: [], plugins: [] })
  writeFileSync(join(outside, 'vibesquad'), readFileSync(place.launcher), { mode: 0o755 })
  rmSync(join(place.vibesquad, name), { recursive: true, force: true })
  symlinkSync(outside, join(place.vibesquad, name))
  const before = listing(outside)
  const ran = await place.installed(['uninstall', '--yes'])
  expect(listing(outside)).toEqual(before)
  // `node` is a link that we make ourselves.
  expect(ran).toMatchObject({ code: name === 'node' ? 0 : 1, stderr: '' })
  if (name !== 'node') expect(ran.stdout).toContain(`\n${name}\n`)
  expect(existsSync(place.vibesquad) ? readdirSync(place.vibesquad) : []).toEqual(name === 'node' ? [] : [name])
})

test('the launcher does not run a program from a linked versions folder, or put a link in the folder that node goes to', async () => {
  const outside = join(place.root, 'outside')
  mkdirSync(join(outside, '1.2.3'), { recursive: true })
  writeFileSync(join(outside, '1.2.3/cli.mjs'), `console.log('theirs')`)
  await setup()
  rmSync(join(place.vibesquad, 'node'))
  symlinkSync(outside, join(place.vibesquad, 'node'))
  const before = listing(outside)
  expect((await place.installed(['--version'])).stdout).toBe('0.1.0\n')
  expect(listing(outside)).toEqual(before)

  rmSync(join(place.vibesquad, 'node'))
  for (const name of ['current', 'versions', 'log', 'projects']) rmSync(join(place.vibesquad, name), { recursive: true })
  symlinkSync(outside, join(place.vibesquad, 'versions'))
  expect((await place.installed(['uninstall', '--yes'])).stdout).not.toContain('theirs')
  expect(listing(outside)).toEqual(before)
})

test('uninstall takes vibesquad out of Claude Code and Antigravity, and ~/.gemini is as it was before setup, apart from what agy writes itself', async () => {
  const gemini = place.agyHome
  const cli = join(gemini, 'antigravity-cli')
  // What the maker and agy keep there already.
  for (const folder of ['antigravity-cli/plugin_data/cmux', 'antigravity-cli/mcp/cmux_cmux', 'config/plugins/cmux']) {
    mkdirSync(join(gemini, folder), { recursive: true })
  }
  writeFileSync(join(gemini, 'config/plugins/cmux/plugin.json'), '{"name":"cmux","version":"1.0.0"}')
  writeFileSync(join(cli, 'plugin_data/cmux/keep.json'), '{}')
  const before = listing(gemini)
  await setup()
  expect(await place.installed(['drafts', 'allow'])).toMatchObject({ code: 0, stderr: '' })
  expect(existsSync(join(cli, 'settings.json'))).toBe(true)
  // What agy makes once it has used the plugin, and what it keeps for itself.
  for (const folder of ['plugin_data/vibesquad', 'mcp/vibesquad_vibesquad/tools']) {
    mkdirSync(join(cli, folder), { recursive: true })
    writeFileSync(join(cli, folder, 'get_status.json'), '{}')
  }
  writeFileSync(join(gemini, 'config/import_manifest.json'), '{}')

  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran).toMatchObject({ code: 0, stderr: '', stdout: OFF })
  expect(place.agyChanges()).toEqual([`install ${join(place.vibesquad, 'current/plugin/plugins/vibesquad')}`, 'uninstall vibesquad'])
  expect(place.claudeLists()).toEqual({ marketplaces: [], plugins: [] })
  rmSync(join(gemini, 'config/import_manifest.json'))
  expect(listing(gemini)).toEqual(before)
})

test('with Antigravity refusing, everything else still goes and the line says how to remove it there', async () => {
  await setup()
  place.set('agy-refuses')
  const ran = await place.installed(['uninstall', '--yes'])
  expect(ran).toMatchObject({ code: 1, stderr: '', stdout: `Most of vibesquad is gone. This is left:\n\n${LEFT_IN_AGY}\n` })
  expect(existsSync(place.vibesquad)).toBe(false)
  expect(place.claudeLists()).toEqual({ marketplaces: [], plugins: [] })

  // A second time, it is in Antigravity only, and that is the one to reload.
  place.unset('agy-refuses')
  expect(await place.cli(one, ['uninstall', '--yes'])).toMatchObject({ code: 0, stdout: `vibesquad is off this computer.\n${RELOAD_AGY}\n` })
  expect(place.agyPlugins()).toEqual([])
})

test('with only Antigravity on the computer, uninstall names only Antigravity', async () => {
  place.set('claude-broken')
  expect(await place.cli(one, ['setup', 'antigravity', '--yes'])).toMatchObject({ code: 0, stderr: '' })
  const ran = await place.installed(['uninstall'], { extra: { AT_A_TERMINAL: 'yes' }, input: 'y\n' })
  expect(ran.stdout).toContain('This takes the vibesquad plugin out of Antigravity, deletes the helper')
  expect(ran).toMatchObject({ code: 0, stderr: '', stdout: expect.stringMatching(`\nvibesquad is off this computer.\n${RELOAD_AGY}\n$`) })
  expect(ran.stdout).not.toContain('Claude Code')
  expect(place.agyPlugins()).toEqual([])
})

test('the launcher’s last-resort uninstall names a plugin still in Antigravity', async () => {
  await almostGone()
  place.setClaudeLists({ marketplaces: [], plugins: [] })
  expect(await place.installed(['uninstall', '--yes'])).toEqual({
    code: 1, signal: null, stderr: '', stdout: `Most of vibesquad is gone. This is left:\n\n${LEFT_IN_AGY}\n`,
  })
  expect(existsSync(place.vibesquad)).toBe(false)

  await almostGone()
  place.setClaudeLists({ marketplaces: [], plugins: [] })
  await place.run(join(place.bin, 'agy'), ['plugin', 'uninstall', 'vibesquad'])
  expect(await place.installed(['uninstall', '--yes'])).toEqual({ code: 0, signal: null, stderr: '', stdout: OFF })
})

const CLAUDE_SILENT = "The plugin in Claude Code, because Claude Code didn't answer. To remove it, run: claude plugin marketplace remove vibesquad"

test('a Claude Code that does not answer is named only when a copy of ours is in its folder', async () => {
  await setup()
  place.set('claude-broken')
  expect(await place.installed(['uninstall', '--yes'])).toMatchObject({ code: 1, stderr: '', stdout: `Most of vibesquad is gone. This is left:\n\n${CLAUDE_SILENT}\n` })
  expect(place.agyPlugins()).toEqual([])
  rmSync(join(place.home, '.claude'), { recursive: true })

  // Claude Code's folder can be elsewhere.
  const config = join(place.root, 'claude config')
  const extra = { CLAUDE_CONFIG_DIR: config }
  expect(await place.cli(one, ['setup', '--yes'], { extra })).toMatchObject({ code: 0, stderr: '' })
  mkdirSync(join(config, 'plugins/cache/vibesquad/vibesquad/0.1.0'), { recursive: true })
  expect(await place.installed(['uninstall', '--yes'], { extra })).toMatchObject({ code: 1, stdout: expect.stringContaining(CLAUDE_SILENT) })

  // Without one, as for someone who never had Claude Code, it isn't named.
  rmSync(config, { recursive: true })
  await setup()
  expect(await place.installed(['uninstall', '--yes'], { extra })).toMatchObject({ code: 0, stdout: `vibesquad is off this computer.\n${RELOAD_AGY}\n` })
})

test('the launcher’s last-resort uninstall with Antigravity only names only Antigravity, and an empty list there is nothing of ours', async () => {
  place.set('claude-broken')
  await almostGone()
  expect(await place.installed(['uninstall', '--yes'])).toEqual({
    code: 1, signal: null, stderr: '', stdout: `Most of vibesquad is gone. This is left:\n\n${LEFT_IN_AGY}\n`,
  })
  await almostGone()
  await place.run(join(place.bin, 'agy'), ['plugin', 'uninstall', 'vibesquad'])
  expect(place.agyPlugins()).toEqual([])
  expect(await place.installed(['uninstall', '--yes'])).toEqual({ code: 0, signal: null, stderr: '', stdout: `vibesquad is off this computer.\n${RELOAD_AGY}\n` })

  // A copy of ours in Claude Code's folder is named, also when claude doesn't answer.
  await almostGone()
  await place.run(join(place.bin, 'agy'), ['plugin', 'uninstall', 'vibesquad'])
  mkdirSync(join(place.home, '.claude/plugins/cache/vibesquad'), { recursive: true })
  expect(await place.installed(['uninstall', '--yes'])).toMatchObject({ code: 1, stdout: `Most of vibesquad is gone. This is left:\n\n${CLAUDE_SILENT}\n` })
})
