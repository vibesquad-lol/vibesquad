import { join } from 'node:path'
import { here, Problem } from './places.ts'
import { run } from './run.ts'

/**
 * The path of a Node that is new enough and will still be there after an update. The launcher does the looking, so setup
 * and the launcher always agree. `running` is the Node this program runs on.
 */
export function lastingNode(running = process.execPath, launcher = join(here(), 'launcher.sh')): string {
  const { ok, stdout } = run('/bin/sh', [launcher, 'find-node', running])
  if (ok) return stdout.replace(/\n$/, '')
  const found = stdout.split('\n').filter(Boolean)
  const list = new Intl.ListFormat('en').format(found)
  throw new Problem(
    `VibeSquad needs Node 22 or newer. ${found.length ? `This computer has ${list}.` : 'This computer has none that it can use.'} ` +
      'Get the newest from https://nodejs.org, then run this again.',
    ['Node 22 or newer'],
  )
}
