import { closeSync, fstatSync, lstatSync, opendirSync, openSync, readSync } from 'node:fs'
import { join } from 'node:path'
import { kindOf } from './folder.ts'
import { git } from './git.ts'

// Git writes down when a branch of a remote last moved here, and why. It does that for every push that arrived, however it
// was typed, and not for one that failed or was only tried out.

const ENDING = 64 * 1024
// Some repos have more branches than there is time for when a turn ends.
const MOST_FILES = 20_000
const MOST_READ = 1000

/** True when something was pushed after `since`. `records` is the .git folder that all worktrees of the repo share. */
export function newPush(records: string, since: number): boolean {
  if (kindOf(join(records, 'reftable')) === 'folder') return hasPush(reflog(records), /@\{(\d+)\}\tupdate by push$/, since)
  return logs(join(records, 'logs/refs/remotes'), since)
    .some((path) => hasPush(orNothing(() => ending(path), ''), /> (\d+) [+-]\d{4}\tupdate by push$/, since))
}

const hasPush = (text: string, line: RegExp, since: number) => text.split('\n').some((one) => Number(line.exec(one)?.[1]) * 1000 > since)

/** In this way of keeping them, the records are only for git to read. */
const reflog = (records: string) =>
  git(records, '-c', 'log.showSignature=false', 'log', '--walk-reflogs', '--remotes', '--date=unix', '--format=%gd%x09%gs', '--max-count=200').stdout

/** One that can't be read says nothing about the others. */
function orNothing<T>(read: () => T, nothing: T): T {
  try {
    return read()
  } catch {
    return nothing
  }
}

/** The logs that changed after `since`, the last one first. */
function logs(top: string, since: number): string[] {
  const folders = kindOf(top) === 'folder' ? [top] : []
  const found: { path: string; at: number }[] = []
  for (let seen = 0; folders.length && seen < MOST_FILES;) {
    const path = folders.pop()!
    const folder = orNothing(() => opendirSync(path), null)
    for (let entry; seen < MOST_FILES && (entry = orNothing(() => folder!.readSync(), null)); seen++) {
      const one = join(path, entry.name)
      const at = entry.isFile() ? orNothing(() => lstatSync(one).mtimeMs, 0) : 0
      if (entry.isDirectory()) folders.push(one)
      else if (at >= since && at > 0) found.push({ path: one, at })
    }
    folder?.closeSync()
  }
  return found.sort((a, b) => b.at - a.at).slice(0, MOST_READ).map(({ path }) => path)
}

/** The last part of a file. The newest lines are there. */
function ending(path: string): string {
  const file = openSync(path, 'r')
  try {
    const { size } = fstatSync(file)
    const bytes = Buffer.alloc(Math.min(size, ENDING))
    return bytes.toString('utf8', 0, readSync(file, bytes, 0, bytes.length, size - bytes.length))
  } finally {
    closeSync(file)
  }
}
