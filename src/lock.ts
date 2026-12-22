import { existsSync, lstatSync, readlinkSync, renameSync, rmSync, symlinkSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { dirname } from 'node:path'
import { kindOf, makeHomeFolder, markHomeFolder, removeHomeFolder } from './folder.ts'
import { places, Problem, show } from './places.ts'
import { childEnvironment, run } from './run.ts'
import { refusal } from './words.ts'

const MINUTE = 60_000

/**
 * Lets one setup or uninstall work at a time. The lock is a link that names the process, because making a link is one
 * step: it can't be left half written. `work` is told whether the folder was vibesquad's already. When `work` has emptied
 * the folder, the lock is the last thing in it, so nothing else can start before that.
 */
export async function oneAtATime<T>(say: (line: string) => void, work: (isNew: boolean) => T | Promise<T>): Promise<T> {
  const lock = places.lock()
  const giveUpAt = Date.now() + 10 * MINUTE
  let made = false
  try {
    for (let tries = 0; ; tries++) {
      made = makeHomeFolder() || made
      if (take(lock, String(process.pid), tries)) break
      if (Date.now() > giveUpAt) {
        throw new Problem(
          'vibesquad is still being set up or removed in another window, so nothing was changed here. When that is done, run ' +
            `this again. If there is no other window, run this first: rm ${show(lock)}`,
        )
      }
      if (tries === 0) say('vibesquad is already being set up or removed in another window. Waiting for that to finish.')
      await sleep(100)
    }
    return await work(mark(made))
  } finally {
    if (ownerOf(lock) === String(process.pid)) rmSync(lock, { force: true })
    if (made) removeHomeFolder()
  }
}

let taken = 0
/**
 * Lets one run of the helper at a time do `work`, also when both are in this process. For work of seconds, not minutes.
 * `patience` is how many milliseconds to wait for a turn.
 */
export async function holding<T>(lock: string, work: () => T | Promise<T>, patience = 3 * MINUTE): Promise<T> {
  const me = `${process.pid}.${++taken}`
  const giveUpAt = performance.now() + patience
  for (let tries = 0; !take(lock, me, tries); tries++) {
    if (!existsSync(dirname(lock))) throw refusal('not_set_up')
    if (performance.now() > giveUpAt) throw refusal('busy')
    await sleep(100)
  }
  try {
    return await work()
  } finally {
    // After half an hour someone else can have taken it.
    if (ownerOf(lock) === me) rmSync(lock, { force: true })
  }
}

/** Takes away a lock whose owner ended without letting go of it, so it isn't left behind when the folder is emptied. */
export function dropIfGone(lock: string): void {
  const owner = ownerOf(lock)
  if (owner !== null && isGone(lock, parseInt(owner, 10), true)) clear(lock, owner)
}

/** Returns true when the folder wasn't vibesquad's yet. */
function mark(made: boolean): boolean {
  try {
    return markHomeFolder()
  } catch (error) {
    // A full disk can leave the marker empty.
    if (made) rmSync(places.marker(), { force: true })
    throw error
  }
}

/** The owner's name starts with its process number. */
function take(lock: string, me: string, tries: number): boolean {
  if (!['nothing', 'link'].includes(kindOf(lock))) {
    throw new Problem(`There is something at ${show(lock)} that vibesquad didn't put there. Move it, then run this again.`)
  }
  const owner = ownerOf(lock)
  if (owner !== null && isGone(lock, parseInt(owner, 10), tries % 20 === 0)) clear(lock, owner)
  try {
    symlinkSync(me, lock)
    return true
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    // ENOENT: an uninstall that just finished took the folder away.
    if (code === 'EEXIST' || code === 'ENOENT') return false
    throw error
  }
}

function ownerOf(lock: string): string | null {
  try {
    return readlinkSync(lock)
  } catch {
    return null
  }
}

function isGone(lock: string, pid: number, lookCloser: boolean): boolean {
  try {
    const { mtimeMs } = lstatSync(lock)
    if (!(pid > 0) || Date.now() - mtimeMs > 30 * MINUTE) return true
    process.kill(pid, 0)
    // The number of a process that ended can be given to another one. That one was started after the lock was made.
    return lookCloser && startOf(pid) > mtimeMs + 5000
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH'
  }
}

/** When a process started, or 0 when that can't be found out. */
function startOf(pid: number): number {
  const { ok, stdout } = run('ps', ['-o', 'lstart=', '-p', String(pid)], { timeout: 5000, env: { ...childEnvironment(), LC_ALL: 'C' } })
  return (ok && Date.parse(stdout.trim())) || 0
}

/** Removes a lock left by a setup that was stopped, but not one that another setup took a moment ago. */
function clear(lock: string, owner: string): void {
  const aside = `${lock}.${process.pid}`
  try {
    renameSync(lock, aside)
    const taken = readlinkSync(aside)
    if (taken !== owner) symlinkSync(taken, lock)
  } catch {
    // Someone else was first.
  }
  rmSync(aside, { force: true })
}
