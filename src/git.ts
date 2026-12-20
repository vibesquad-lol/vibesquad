import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { kindOf } from './folder.ts'
import { childEnvironment, run } from './run.ts'
import { refusal } from './words.ts'

/** How many milliseconds git can take. The hook has less, because the maker is waiting. */
export const patience = { git: 10_000 }

// A repo can say that its missing commits come from somewhere else, and by which program. Git would start that program, or
// use the internet, when it only has to read something. The second one is for a git that doesn't know the first.
const NOTHING_FROM_ELSEWHERE = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' }

/** Runs git for one folder, without what a git hook that started this would tell it: that could be another repo. */
export function git(folder: string, ...args: string[]) {
  const env = Object.fromEntries(Object.entries(childEnvironment()).filter(([name]) => !name.startsWith('GIT_')))
  const answer = run('git', ['-C', folder, ...args], { env: { ...env, ...NOTHING_FROM_ELSEWHERE, LC_ALL: 'C' }, timeout: patience.git })
  // Not the same as a no: a repo would be taken for a plain folder.
  if (answer.timedOut) throw refusal('git_slow')
  return answer
}

export const SETTING = 'vibesquad.project'

/**
 * False when the settings of the repo with this `.git` aren't a file of its own. Git waits forever for a pipe, and writes
 * through a link into someone else's file.
 */
export function hasOwnSettings(dotGit: string): boolean {
  let folder = dotGit
  try {
    // A worktree has a file here that names a folder, and that one names the folder with the settings.
    if (kindOf(dotGit) === 'file') folder = resolve(dotGit, '..', readFileSync(dotGit, 'utf8').replace(/^gitdir: /, '').trim())
    const common = join(folder, 'commondir')
    if (kindOf(common) === 'file') folder = resolve(folder, readFileSync(common, 'utf8').trim())
    return ['file', 'nothing'].includes(kindOf(join(folder, 'config')))
  } catch {
    return false
  }
}
