import {
  chmodSync, copyFileSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync,
} from 'node:fs'
import { basename, delimiter, dirname, join } from 'node:path'
import { addPlugin, checkPluginList, claudeWorks, PLUGIN, removePlugin } from './claude.ts'
import { checkHomeFolder, emptyHomeFolder, installedVersion, kindOf, listOurs } from './folder.ts'
import { oneAtATime } from './lock.ts'
import { log, withoutKeys } from './log.ts'
import { lastingNode } from './node.ts'
import { guide } from './guide.ts'
import { allowDrafts, describeDrafts, draftsCommand, hasRules, QUESTION } from './permissions.ts'
import { GET_IT, here, homeFolder, isNewer, listFolder, places, Problem, runsFromInstalledCopy, show, versionIn } from './places.ts'
import { childEnvironment, run, runWithAll } from './run.ts'

export type SetupReply = {
  ok: boolean; installed: string[]; needs: string[]; next: string; guide: string
  /** For an agent that runs setup: only the maker can say yes to this. */
  askTheMaker?: { question: string; next: string }
}
export type Talk = {
  say: (line: string) => void
  /** Asks a yes or no question. Not there when nobody can answer. */
  ask?: (question: string, otherwise: boolean) => Promise<boolean>
  /** True when a person reads this, and not an agent. Someone who said --yes isn't asked anything. */
  isPerson?: boolean
}

const RESTART = 'Restart Claude Code to load it.\nThen open a project and say: write a VibeSquad post.'
/** For an agent. The maker just told it about something, and shouldn't have to tell it again after a restart. */
const DRAFT_NOW = "You can write a first draft right now, with the commands in `guide`. That needs no restart. VibeSquad's own tools are there once Claude Code was restarted."
export const howToRemove = () => `To take it out again: ${show(places.launcher())} uninstall`
const whatIsAdded = () => ['The VibeSquad plugin in Claude Code', `A small helper in ${show(homeFolder())}`]
const asList = (lines: string[]) => lines.map((line) => `  ${line}`).join('\n')

/** Returns null when the person says no. */
export async function setup({ say, ask, isPerson }: Talk): Promise<SetupReply | null> {
  if (process.platform !== 'darwin' && process.platform !== 'linux') {
    throw new Problem('VibeSquad works on Macs and Linux for now, so nothing was changed on this computer.', ['A Mac or Linux'])
  }
  const mine = versionIn(here())
  if (!mine) throw new Problem(`Part of this copy of VibeSquad is missing, so nothing was changed. To get a new one, run: ${GET_IT}@latest`)
  checkHomeFolder()
  if (!claudeWorks()) {
    throw new Problem(
      "VibeSquad couldn't find a `claude` command that works, so nothing was changed. If you use Claude Code as an app, get its command too: " +
        'https://code.claude.com/docs/en/setup. If `claude` does work when you type it, it can be an alias. Then put the folder that program is in on your PATH. ' +
        'After that, run this again.',
      ['The claude command'],
    )
  }
  const node = lastingNode()
  const isConnected = !!checkPluginList().plugin

  if (ask && !installedVersion()) {
    say('VibeSquad helps Claude Code write short posts for your friends about what you build.\n')
    say(`This adds:\n${asList(whatIsAdded())}\n\nNothing else on this computer changes, and you can take it out any time.\n`)
    if (!(await ask('Add VibeSquad to Claude Code?', true))) return null
  }

  const current = versionIn(places.current())
  const goBack = current !== null && isNewer(current, mine) && !works(node, places.current())
  if (goBack) {
    const about = `VibeSquad ${current} is on this computer, but it doesn't work. This one is older (${mine}).`
    const newest = `To get the newest one, run: ${GET_IT}@latest`
    if (!ask) throw new Problem(`${about} Nothing was changed. ${newest}`)
    say(`${about} ${newest}\n`)
    if (!(await ask(`Put version ${mine} in its place?`, false))) return null
  }

  const reply = await oneAtATime(say, async (isNew) => {
    const done = { helper: false }
    try {
      return await install(node, mine, { say, isPerson }, done, goBack)
    } catch (error) {
      throw afterFailure(error, isNew, done.helper)
    }
  })
  const closing = `${reply.next}\n${howToRemove()}`
  const isAsked = !isConnected && !hasRules()
  if (isPerson) {
    if (isAsked) await aboutDrafts({ say, ask, isPerson })
    // Last, because this is what they do now.
    say(closing)
    return reply
  }
  say(closing)
  const more = isAsked ? await aboutDrafts({ say, ask, isPerson }) : {}
  say(`\nguide:\n${reply.guide}`)
  return { ...reply, ...more }
}

/** Asks once if drafts may be written without asking, or says what an agent has to ask the maker. No answer is a no. */
async function aboutDrafts({ say, ask, isPerson }: Talk): Promise<Pick<SetupReply, 'askTheMaker'>> {
  if (!ask && isPerson) {
    say(describeDrafts().line)
    return {}
  }
  if (!ask) {
    const next = `Ask the maker this, in these words. Only after a clear yes to this question, run: ${draftsCommand('allow')}`
    say(`\n${QUESTION}\n${next}`)
    return { askTheMaker: { question: QUESTION, next } }
  }
  say('')
  if (!(await ask(QUESTION, false))) return {}
  // VibeSquad is set up by now, also when this doesn't work.
  say(`\n${await allowDrafts().catch((error) => explain(error).message)}`)
  return {}
}

/** Takes back what a first setup did before it failed, and says how things are now. */
function afterFailure(error: unknown, isNew: boolean, helperChanged: boolean): Problem {
  const { message, needs, detail } = explain(error)
  if (!isNew) {
    if (detail) log('setup', detail)
    // Our folder can also be there without VibeSquad in it, after a first setup that was stopped.
    const now = [!helperChanged && installedVersion() ? ' VibeSquad stays as it was.' : '', detail ? ` The details are in ${show(places.log())}.` : '']
    return new Problem(message + now.join(''), needs)
  }
  let left: string[]
  try {
    left = [...(helperChanged ? removePlugin() : []), ...emptyHomeFolder()]
  } catch {
    left = [show(homeFolder())]
  }
  // The log goes away too, so this says the part that matters.
  const said = detail ? ` This is what went wrong: ${withoutKeys(detail).trim().split('\n')[0].slice(0, 200)}` : ''
  return new Problem(`${message}${left.length ? '' : ' Nothing was changed.'}${said}${left.map((line) => `\nThis is left: ${line}`).join('')}`, needs)
}

/** `done.helper` turns true once the helper itself isn't as it was. */
async function install(node: string, mine: string, { say, isPerson }: Talk, done: { helper: boolean }, goBack: boolean): Promise<SetupReply> {
  checkHomeFolder()
  const before = versionIn(places.current())
  if (before !== mine) say('This takes a few seconds.\n')
  const changed = await installHelper(node, mine, done, goBack)
  const version = versionIn(places.current())!
  const plugin = addPlugin(version)
  if (changed || plugin.changed) log('setup', `VibeSquad ${version} is installed.`)

  const restart = `${isPerson ? 'Restart' : 'Ask the maker to restart'} Claude Code to use it.`
  const next = plugin.off ? `VibeSquad is turned off in Claude Code. To turn it on: claude plugin enable ${PLUGIN}`
    : !before ? (isPerson ? RESTART : DRAFT_NOW)
    // A Claude Code that is open still has the tools from before, and nobody asked for a draft.
    : before !== version ? (isPerson ? restart : `VibeSquad was updated. ${restart}`)
    : changed || plugin.changed ? `It had a part missing, and that is back. ${restart}`
    : `Nothing to do. It was already set up.${isPerson ? '' : " If you don't have VibeSquad's tools yet, the commands in `guide` do the same."}`
  if (version !== mine) say(`You already have VibeSquad ${version}, which is newer than this one (${mine}), so that one stays.`)
  if (!before) say(`VibeSquad is in Claude Code.\n\nAdded:\n${asList(whatIsAdded())}\n`)
  else if (before !== version) say(`VibeSquad is now version ${version}.`)
  else say(`VibeSquad ${version} is in Claude Code.`)
  return { ok: true, installed: whatIsAdded(), needs: [], next, guide: guide() }
}

/** Puts this version in the home folder and starts using it. Returns false when there was nothing to do. */
async function installHelper(node: string, mine: string, done: { helper: boolean }, goBack: boolean): Promise<boolean> {
  for (const folder of [places.versions(), places.projects(), dirname(places.launcher())]) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
  }
  // Left by a setup that was stopped.
  removeVersions((name) => name.endsWith('.new'))

  const current = versionIn(places.current())
  const staysNewer = current !== null && isNewer(current, mine) && !goBack
  let changed = false
  if (!staysNewer) {
    const folder = join(places.versions(), mine)
    const built = !(sameFiles(here(), folder) && works(node, folder))
    if (built) await build(node, folder)
    done.helper = true
    const before = use(mine)
    changed = built || before !== mine
    if (changed) removeOldVersions([mine, built && before === mine ? `${mine}.old` : before])
  }
  done.helper = true
  rememberNode(node)
  // After the version it belongs to, so it never meets one that isn't there.
  return putLauncher() || changed
}

/** Builds the version next to what is there, tries it, and only then puts it in its place. */
async function build(node: string, folder: string): Promise<void> {
  const fresh = `${folder}.new`
  const old = `${folder}.old`
  try {
    copyFiles(here(), fresh)
    await installPackages(node, fresh)
    makePrivate(fresh)
    const { ok, output } = tryOut(node, fresh)
    if (!ok) {
      throw new Problem("This version of VibeSquad doesn't run on this computer.", [], `The new copy didn't run: ${output}`)
    }
    if (kindOf(folder) === 'folder') {
      rmSync(old, { recursive: true, force: true })
      renameSync(folder, old)
    }
    renameSync(fresh, folder)
  } catch (error) {
    if (kindOf(folder) === 'nothing' && kindOf(old) === 'folder') renameSync(old, folder)
    rmSync(fresh, { recursive: true, force: true })
    throw error
  }
}

const FULL = "This computer's disk is full. Make some room, then run this again."

/** Gets `sharp`, which prepares pictures, and nothing that the lock file doesn't name. No package's own scripts run. */
async function installPackages(node: string, folder: string): Promise<void> {
  // The flags that look spare undo settings someone can have in their own npm.
  const flags = [
    '--omit=dev', '--include=optional', '--ignore-scripts', '--global=false', '--workspaces=false', '--package-lock=true',
    '--dry-run=false', '--audit=false', '--fund=false', '--loglevel=error',
  ]
  // The npm that came with this Node, when there is one, and never on an older Node that is first on the path.
  const environment = childEnvironment()
  const path = [dirname(node), environment.PATH].join(delimiter)
  const { ok, code, output } = await runWithAll('npm', ['ci', ...flags], {
    cwd: folder, timeout: 5 * 60_000, env: { ...environment, PATH: path },
  })
  if (ok) return
  const detail = `npm ci: ${output || `exit ${code}`}`
  if (/ENOSPC|no space left/i.test(output)) throw new Problem(FULL, [], detail)
  if (/spawn npm ENOENT/.test(output)) {
    throw new Problem('VibeSquad needs npm, which comes with Node. Get Node from https://nodejs.org, then run this again.', ['npm'])
  }
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|network/i.test(output)) {
    throw new Problem("VibeSquad couldn't reach npm. Check your internet connection, then run this again.", ['Internet'], detail)
  }
  throw new Problem("npm couldn't get one of the parts VibeSquad needs.", [], detail)
}

/** What to tell the person about an error, also one from the computer itself. */
export function explain(error: unknown): Problem {
  if (error instanceof Problem) return error
  const { code, message } = error as NodeJS.ErrnoException
  if (code === 'ENOSPC' || code === 'EDQUOT') return new Problem(FULL, [], message)
  if (code && ['EACCES', 'EPERM', 'EROFS', 'EEXIST', 'ENOENT', 'ENOTDIR', 'ELOOP'].includes(code)) {
    return new Problem(`VibeSquad can't write in ${show(homeFolder())}. Check that folder, then run this again.`, [], message)
  }
  return new Problem('Something went wrong.', [], message)
}

const tryOut = (node: string, folder: string) => run(node, [join(folder, 'cli.mjs'), 'status', '--self', '--json'])
const works = (node: string, folder: string) => tryOut(node, folder).ok

/** Makes a link, or moves the one that is there, in one step. Returns what it pointed at before. */
function pointLink(link: string, target: string): string | null {
  const before = kindOf(link) === 'link' ? readlinkSync(link) : null
  if (before === target) return before
  rmSync(`${link}.new`, { force: true })
  symlinkSync(target, `${link}.new`)
  renameSync(`${link}.new`, link)
  return before
}

const rememberNode = (node: string) => void pointLink(places.node(), node)

/** Starts using a version. Returns the one that was used before. */
function use(version: string): string | null {
  const before = pointLink(places.current(), join('versions', version))
  return before && basename(before)
}

/** An agent that is running may still be using the version before, so that one stays until the next update. */
function removeOldVersions(keep: (string | null)[]): void {
  if (runsFromInstalledCopy()) keep.push(basename(realpathSync(here())))
  removeVersions((name) => !keep.includes(name))
}

function removeVersions(which: (name: string) => boolean): void {
  for (const name of listOurs('versions').filter(which)) rmSync(join(places.versions(), name), { recursive: true, force: true })
}

function putLauncher(): boolean {
  const from = join(places.current(), 'launcher.sh')
  const launcher = places.launcher()
  if (kindOf(launcher) === 'file' && readFileSync(launcher).equals(readFileSync(from)) && lstatSync(launcher).mode & 0o100) return false
  copyFileSync(from, `${launcher}.new`)
  chmodSync(`${launcher}.new`, 0o700)
  renameSync(`${launcher}.new`, launcher)
  return true
}

// The packages npm installed are not part of a copy: npm puts them there again.
const filesIn = (folder: string) => listFolder(folder).filter((name) => name !== 'node_modules')
const isFolder = (path: string) => lstatSync(path).isDirectory()

function copyFiles(from: string, to: string): void {
  mkdirSync(to, { mode: 0o700 })
  for (const name of filesIn(from)) {
    if (isFolder(join(from, name))) copyFiles(join(from, name), join(to, name))
    else copyFileSync(join(from, name), join(to, name))
  }
}

function sameFiles(one: string, other: string): boolean {
  const names = filesIn(one)
  return names.join('/') === filesIn(other).join('/') && names.every((name) => {
    const [a, b] = [join(one, name), join(other, name)]
    if (isFolder(a) !== isFolder(b)) return false
    return isFolder(a) ? sameFiles(a, b) : readFileSync(a).equals(readFileSync(b))
  })
}

function makePrivate(path: string): void {
  const stat = lstatSync(path)
  if (stat.isSymbolicLink()) return
  chmodSync(path, stat.isDirectory() ? 0o700 : 0o600)
  if (stat.isDirectory()) for (const name of listFolder(path)) makePrivate(join(path, name))
}
