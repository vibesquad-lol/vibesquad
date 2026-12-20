import { spawn } from 'node:child_process'
import { basename, join } from 'node:path'
import { afterAll, expect, test, vi } from 'vitest'
import { runWithAll } from '../src/run.ts'
import { removeTemporaryFolders, runningIn, temporaryFolder } from './home.ts'

afterAll(removeTemporaryFolders)

/** Something for sh to run that stays until it is stopped, with a path as the last part of its command. */
const STAY = 'setInterval(() => {}, 1e6)'
const stays = `"${process.execPath}" -e '${STAY}' "$0"`

test('a program that takes too long has ended, with everything it started, before anything else happens', async () => {
  const folder = temporaryFolder()
  // As with a small script in front of the real npm, and a part of that which goes on by itself.
  const ran = runWithAll('/bin/sh', ['-c', `echo started; (${stays} &) ; ${stays}; echo done`, folder], { cwd: folder, timeout: 3000 })
  await expect.poll(() => runningIn(folder).length, { timeout: 2500 }).toBeGreaterThan(2)
  expect(await ran).toMatchObject({ ok: false, timedOut: true, stdout: 'started\n' })
  expect(runningIn(folder)).toEqual([])
})

test.each([['', 'with its output open'], ['>/dev/null 2>&1', 'with its output closed']])('what a program leaves running after its own end is ended too %s', async (output) => {
  const folder = temporaryFolder()
  const ran = await runWithAll('/bin/sh', ['-c', `${stays} ${output} & sleep 0.5; echo done`, folder], { cwd: folder, timeout: 60_000 })
  expect(ran).toMatchObject({ ok: true, timedOut: false, code: 0, stdout: 'done\n' })
  expect(runningIn(folder)).toEqual([])
})

test('a computer that slept past the limit doesn’t end in an error when the program ended meanwhile', async () => {
  const ran = runWithAll('/bin/sh', ['-c', 'echo done'], { cwd: '/', timeout: 1500 })
  // As when setup is stopped with Ctrl+Z: nothing here runs, and the program goes on.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000)
  expect(await ran).toMatchObject({ ok: true, timedOut: false, stdout: 'done\n' })
})

test('something that left the group and still holds the output doesn’t hold us up, and no group is signalled once ours has ended', async () => {
  const folder = temporaryFolder()
  const leave = `require('node:child_process').spawn(process.execPath, ['-e', '${STAY}', process.argv[1]], { detached: true, stdio: 'inherit' }).unref()`
  const kill = vi.spyOn(process, 'kill')
  const before = performance.now()
  expect(await runWithAll(process.execPath, ['-e', leave, folder], { cwd: folder, timeout: 8000 })).toMatchObject({ ok: true, timedOut: false })
  expect(performance.now() - before).toBeLessThan(8000)
  await new Promise((resolve) => setTimeout(resolve, 8500))
  expect(kill.mock.calls.filter(([pid, signal]) => pid < 0 && signal !== 0)).toEqual([])
  kill.mockRestore()
}, 30_000)

test('cleaning up stops what runs in our own folders, and nothing with a name like it', async () => {
  const outer = temporaryFolder()
  vi.stubEnv('TMPDIR', outer)
  const ours = temporaryFolder()
  vi.unstubAllEnvs()
  expect(ours.startsWith(`${outer}/`)).toBe(true)
  const start = (path: string) => spawn(process.execPath, ['-e', STAY, path], { stdio: 'ignore', detached: true })
  const [name, outerName] = [basename(ours), basename(outer)]
  const theirs = [`/elsewhere/${outerName}/site`, `/elsewhere/${name}`, name, `${outer}x/site`, `${outer}-2`, `/copy${ours}/site`].map(start)
  const mine = [ours, join(ours, 'bin/npm')].map(start)
  const ended = mine.map((child) => new Promise((resolve) => child.on('exit', (_code, signal) => resolve(signal))))
  try {
    await expect.poll(() => runningIn(ours).sort()).toEqual(mine.map(({ pid }) => pid).sort())
    removeTemporaryFolders()
    expect(await Promise.all(ended)).toEqual(['SIGKILL', 'SIGKILL'])
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(theirs.map(({ exitCode, signalCode }) => [exitCode, signalCode])).toEqual(theirs.map(() => [null, null]))
    expect(() => runningIn('/')).toThrow()
    expect(() => runningIn(join(import.meta.dirname, '..'))).toThrow()
  } finally {
    for (const child of [...theirs, ...mine]) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }
})

test('it says how the program ended, and what it said', async () => {
  const say = (script: string) => runWithAll('/bin/sh', ['-c', script], { cwd: '/', timeout: 60_000 })
  expect(await say('echo one; echo two >&2')).toMatchObject({ ok: true, timedOut: false, code: 0, stdout: 'one\n', output: 'one\n\ntwo' })
  expect(await say('cat; exit 3')).toMatchObject({ ok: false, code: 3, stdout: '' })
  expect(await say('kill -9 $$')).toMatchObject({ ok: false })
  expect(await runWithAll('vibesquad-no-such-program', [], { cwd: '/', timeout: 60_000 })).toMatchObject({ ok: false, output: expect.stringContaining('spawn vibesquad-no-such-program ENOENT') })
})
