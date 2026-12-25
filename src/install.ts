import {
  chmodSync, copyFileSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync,
} from 'node:fs'
import { basename, delimiter, dirname, join } from 'node:path'
import { SCAN_PROMPT } from '@vibesquad/core'
import { AGENTS, agent, agentsHere, together, type AgentId, type AgentPlugin, type PluginState } from './agents.ts'
import { aboutAccount, connectNow, type ConnectReply } from './connect-now.ts'
import { checkHomeFolder, emptyHomeFolder, installedVersion, kindOf, listOurs } from './folder.ts'
import { oneAtATime } from './lock.ts'
import { log, withoutKeys } from './log.ts'
import { lastingNode } from './node.ts'
import { guide } from './guide.ts'
import { allowDrafts, describeDrafts, draftsCommand, hasRules, question } from './permissions.ts'
import {
  GET_IT, here, homeFolder, isNewer, listFolder, places, Problem, runsFromInstalledCopy, show, versionIn,
} from './places.ts'
import { childEnvironment, run, runWithAll } from './run.ts'

export type SetupReply = {
  ok: boolean; installed: string[]; needs: string[]; next: string; guide: string
  /** For an agent that runs setup: only the maker can say yes to this. */
  askTheMaker?: { question: string; next: string }
  /** For an agent that runs setup on a computer that isn't connected: the link for the maker to open. */
  connect?: { link: string; next: string }
}
export type Talk = {
  say: (line: string) => void
  /** Asks a yes or no question. Gives null when the person stops instead, with Ctrl+C or Ctrl+D. Not there when nobody can answer. */
  ask?: (question: string, otherwise: boolean) => Promise<boolean | null>
  /** True when a person reads this, and not an agent. Someone who said --yes isn't asked anything. */
  isPerson?: boolean
  /**
   * Waits until `isDone`, looking every half second. `skipped` when the person stops it with Ctrl+C or their input ends, `late`
   * after `limitMs`. Only there with `ask`.
   */
  wait?: (isDone: () => boolean, limitMs: number) => Promise<'done' | 'skipped' | 'late'>
}

// A plugin installed from the shell loads in an agent that is open as each agent's `reload` line says: for Claude Code,
// /reload-plugins, with no restart.
/** How to load vibesquad in each of these agents that is open, one line each. */
const reloadLines = (agents: AgentPlugin[]) => agents.map(({ reload }) => reload).join('\n')
/** For a person, after vibesquad was added to these agents: how to load it, then what to say. */
const closingLines = (agents: AgentPlugin[]) => `${reloadLines(agents)}\nThen open a project and say: write a vibesquad post.`
/** For an agent. The maker just told it about something, and shouldn't have to tell it again after a reload. */
const draftNow = (agents: AgentPlugin[]) =>
  `You can write a first draft right now, with the commands in \`guide\`. vibesquad's own tools load once the maker does this:\n${reloadLines(agents)}`
export const howToRemove = () => `To take it out again: ${show(places.launcher())} uninstall`
const whatIsAdded = (agents: AgentPlugin[]) => [...agents.map(({ name }) => `The vibesquad plugin in ${name}`), `A small helper in ${show(homeFolder())}`]
const asList = (lines: string[]) => lines.map((line) => `  ${line}`).join('\n')

/** Returns null when the person says no. `only` sets vibesquad up in that agent only. */
export async function setup({ say, ask, wait, isPerson }: Talk, only?: AgentId): Promise<SetupReply | null> {
  if (process.platform !== 'darwin' && process.platform !== 'linux') {
    throw new Problem('vibesquad works on Macs and Linux for now, so nothing was changed on this computer.', ['A Mac or Linux'])
  }
  const mine = versionIn(here())
  if (!mine) throw new Problem(`Part of this copy of vibesquad is missing, so nothing was changed. To get a new one, run: ${GET_IT}@latest`)
  checkHomeFolder()
  const found = agentsHere()
  const which = pickAgents(found, only)
  const node = lastingNode()

  const chosen = await askAboutAgents(which, { say, ask })
  if (!chosen) return null
  const { ready, failed } = checkAgents(chosen.agents)

  const current = versionIn(places.current())
  const goBack = current !== null && isNewer(current, mine) && !works(node, places.current())
  if (goBack) {
    const about = `vibesquad ${current} is on this computer, but it doesn't work. This one is older (${mine}).`
    const newest = `To get the newest one, run: ${GET_IT}@latest`
    if (!ask) throw new Problem(`${about} Nothing was changed. ${newest}`)
    say(`${about} ${newest}\n`)
    if (!(await ask(`Put version ${mine} in its place?`, false))) return null
  }

  const reply = await oneAtATime(say, async (isNew) => {
    const done = { helper: false }
    try {
      return await install(node, mine, { say, isPerson }, done, goBack, { ...chosen, agents: ready, failed })
    } catch (error) {
      throw afterFailure(error, isNew, done.helper, ready)
    }
  })
  // About every agent this setup was asked to add, by name, unless all of them have the rules. On a first setup that is each
  // one, also one that still had the plugin from before: vibesquad's folder can go without it, and nobody was asked since.
  const justAdded = ready.filter((one) => which.isFirst || chosen.added.includes(one))
  const asked = justAdded.every(({ id }) => hasRules(id)) ? [] : justAdded
  // `drafts allow` alone is for every agent vibesquad is in, and the maker is asked about these only.
  const inNow = found.filter(({ agent, plugin }) => ready.includes(agent) || plugin !== 'missing')
  const named = asked.length === 1 ? asked[0].id : undefined
  // Before the drafts question: drafting comes after connecting. vibesquad is set up by now, also when this doesn't work, and
  // then the first post connects.
  const connecting = await connectNow({ say, ask, wait, isPerson }, inNow.map(({ agent }) => agent.id)).catch((error): ConnectReply => {
    const { detail, message } = explain(error)
    log('setup', `No link to connect: ${detail ?? message}`)
    return { state: 'skipped', next: aboutAccount() }
  })
  if (isPerson) {
    // Someone who said --yes gets the link to open.
    if (connecting.state === 'link') say(connecting.next)
    if (asked.length) await aboutDrafts({ say, ask, isPerson }, asked, named)
    // Last, because this is what they do now. A wait that just ended said how it went already.
    const said = connecting.state === 'connected' || connecting.state === 'late'
    say(said ? reply.next : `${aboutAccount()}\n${reply.next}`)
    const isIn = connecting.state === 'connected' || connecting.state === 'already'
    if (isIn && (connecting.state === 'connected' || current !== versionIn(places.current()))) say(`\nTo find something to post, say this to your agent:\n\n  ${SCAN_PROMPT}`)
    return reply
  }
  say(`${reply.next}\n${connecting.next}`)
  const more = asked.length ? await aboutDrafts({ say, ask, isPerson }, asked, named) : {}
  say(`\nguide:\n${reply.guide}`)
  const { link, next } = connecting
  return { ...reply, ...more, ...(link && { connect: { link, next } }) }
}

/**
 * Asks once if these agents may write drafts without asking, or says what an agent has to ask the maker. No answer is a
 * no, and so is a stop: vibesquad is set up by now. `only` is the one agent that `drafts allow` has to name.
 */
async function aboutDrafts({ say, ask, isPerson }: Talk, agents: AgentPlugin[], only?: AgentId): Promise<Pick<SetupReply, 'askTheMaker'>> {
  const ids = agents.map(({ id }) => id)
  if (!ask && isPerson) {
    say(describeDrafts(ids).map(({ line }) => line).join('\n'))
    return {}
  }
  const words = question(agents)
  if (!ask) {
    const next = `Ask the maker this, in these words. Only after a clear yes to this question, run: ${draftsCommand('allow', only)}`
    say(`\n${words}\n${next}`)
    return { askTheMaker: { question: words, next } }
  }
  say('')
  if (!(await ask(words, false))) {
    // A no adds nothing, and takes nothing away from an agent that has the rules already.
    const still = describeDrafts(ids).filter(({ drafts }) => drafts === 'allow').map(({ line }) => line)
    if (still.length) say(`\n${still.join('\n')}`)
    return {}
  }
  // vibesquad is set up by now, also when this doesn't work.
  say(`\n${await allowDrafts(ids).catch((error) => explain(error).message)}`)
  return {}
}

/** Takes back what a first setup did before it failed, and says how things are now. */
function afterFailure(error: unknown, isNew: boolean, helperChanged: boolean, agents: AgentPlugin[]): Problem {
  const { message, needs, detail } = explain(error)
  if (!isNew) {
    if (detail) log('setup', detail)
    // Our folder can also be there without vibesquad in it, after a first setup that was stopped.
    const now = [!helperChanged && installedVersion() ? ' vibesquad stays as it was.' : '', detail ? ` The details are in ${show(places.log())}.` : '']
    return new Problem(message + now.join(''), needs)
  }
  let left: string[]
  try {
    left = [...(helperChanged ? agents.flatMap((one) => one.remove()) : []), ...emptyHomeFolder()]
  } catch {
    left = [show(homeFolder())]
  }
  // The log goes away too, so this says the part that matters.
  const said = detail ? ` This is what went wrong: ${withoutKeys(detail).trim().split('\n')[0].slice(0, 200)}` : ''
  return new Problem(`${message}${left.length ? '' : ' Nothing was changed.'}${said}${left.map((line) => `\nThis is left: ${line}`).join('')}`, needs)
}

/** `done.helper` turns true once the helper itself isn't as it was. */
async function install(
  node: string, mine: string, { say, isPerson }: Talk, done: { helper: boolean }, goBack: boolean, chosen: Chosen & { failed: Failed },
): Promise<SetupReply> {
  checkHomeFolder()
  const before = versionIn(places.current())
  if (before !== mine) say('This takes a few seconds.\n')
  const changed = await installHelper(node, mine, done, goBack)
  const version = versionIn(places.current())!
  const { got, failed } = addToAgents(chosen.agents, version, chosen.failed)
  if (changed || got.some((one) => one.changed)) log('setup', `vibesquad ${version} is installed.`)

  const agents = got.map((one) => one.agent)
  const on = got.filter(({ off }) => !off).map((one) => one.agent)
  const next = [
    ...failed.lines,
    ...got.filter(({ off }) => off).map(({ agent: { name, turnOn } }) => `vibesquad is turned off in ${name}. To turn it on: ${turnOn}`),
    nextStep({ isPerson, before, version, on, added: on.filter((one) => chosen.added.includes(one)), changed: changed || got.some((one) => one.changed) }),
    ...chosen.others.map(({ name, id }) => `${name} is on this computer too. To add vibesquad to it: ${GET_IT} setup ${id}`),
  ].filter(Boolean).join('\n')
  if (version !== mine) say(`You already have vibesquad ${version}, which is newer than this one (${mine}), so that one stays.`)
  // How to take it out comes with what was added. Later, `status` says it.
  if (!before) say(`vibesquad is in ${together(agents)}.\n\nAdded:\n${asList(whatIsAdded(agents))}\n${howToRemove()}\n`)
  else if (before !== version) say(`vibesquad is now version ${version}.`)
  else say(`vibesquad ${version} is in ${together(agents)}.`)
  return { ok: true, installed: whatIsAdded(agents), needs: failed.needs, next, guide: guide() }
}

type Step = { isPerson?: boolean; before: string | null; version: string; on: AgentPlugin[]; added: AgentPlugin[]; changed: boolean }

/** What to do now that vibesquad is in these agents. `added` are the ones it wasn't in before this setup. */
function nextStep({ isPerson, before, version, on, added, changed }: Step): string {
  if (!on.length) return ''
  if (!before) return isPerson ? closingLines(on) : draftNow(on)
  const reload = isPerson ? reloadLines(on) : `Ask the maker to do this, to use it:\n${reloadLines(on)}`
  // An agent that is open still has the tools from before, and nobody asked for a draft.
  if (before !== version) return isPerson ? reload : `vibesquad was updated. ${reload}`
  if (added.length) return isPerson ? closingLines(added) : draftNow(added)
  if (changed) return `It had a part missing, and that is back.${isPerson ? '\n' : ' '}${reload}`
  return `Nothing to do. It was already set up.${isPerson ? '' : " If you don't have vibesquad's tools yet, the commands in `guide` do the same."}`
}

/** The agents this setup is for. `added`: ones vibesquad isn't in yet. `others`: agents here that it isn't for, to say so. */
type Chosen = { agents: AgentPlugin[]; added: AgentPlugin[]; others: AgentPlugin[] }
type Found = { agent: AgentPlugin; plugin: PluginState }[]
/** What couldn't be added, as lines to say, and what that needs. */
type Failed = { lines: string[]; needs: string[] }

const noClaude = () => new Problem(
  "vibesquad couldn't find a `claude` command that works, so nothing was changed. If you use Claude Code as an app, get its command too: " +
    'https://code.claude.com/docs/en/setup. If `claude` does work when you type it, it can be an alias. Then put the folder that program is in on your PATH. ' +
    'After that, run this again.',
  ['The claude command'],
)
const noAgy = () => new Problem(
  "vibesquad couldn't find Antigravity’s agy command that works, so nothing was changed. Get it from https://antigravity.google, then run this again.",
  ['The agy command'],
)
const neither = () => new Problem(
  "vibesquad couldn't find Claude Code or Antigravity on this computer, so nothing was changed. It works with Claude Code’s claude command and " +
    "Antigravity’s agy command. If one of them works when you type it, put the folder it is in on your PATH, then run this again.",
  ['The claude or agy command'],
)

/**
 * The first setup is for every agent here, and a later one for the agents vibesquad is in. When it is in none of them any more,
 * a setup is as the first one, so a person picks again. The others are asked about, or named. With `only`, that one agent.
 */
function pickAgents(found: Found, only?: AgentId): Chosen & { isFirst: boolean } {
  const isIn = found.filter(({ plugin }) => plugin !== 'missing')
  const isFirst = !installedVersion() || !isIn.length
  const isMissing = (one: AgentPlugin) => found.find(({ agent }) => agent === one)?.plugin === 'missing'
  if (only) {
    const one = agent(only)
    if (!found.some(({ agent }) => agent === one)) throw only === 'claude' ? noClaude() : noAgy()
    return { isFirst, agents: [one], added: isFirst || !isMissing(one) ? [] : [one], others: [] }
  }
  if (!found.length) throw neither()
  const agents = (isFirst ? found : isIn).map(({ agent }) => agent)
  return { isFirst, agents, added: [], others: AGENTS.filter((one) => !agents.includes(one) && found.some(({ agent }) => agent === one)) }
}

/** Asks a person which agents to add vibesquad to. Returns null when they want none. Someone who isn't asked gets them all. */
async function askAboutAgents({ isFirst, ...chosen }: Chosen & { isFirst: boolean }, { say, ask }: Talk): Promise<Chosen | null> {
  if (!ask) return chosen
  if (!isFirst) {
    const added: AgentPlugin[] = []
    for (const one of chosen.others) {
      const yes = await ask(`Add vibesquad to ${one.name} too?`, true)
      // A stop isn't a no: nothing happens, also in the agents that vibesquad is in.
      if (yes === null) return null
      if (yes) added.push(one)
    }
    return { agents: AGENTS.filter((one) => chosen.agents.includes(one) || added.includes(one)), added: [...chosen.added, ...added], others: [] }
  }
  say('vibesquad helps your coding agent write short posts for your friends about what you build.\n')
  if (chosen.agents.length === 1) {
    say(`This adds:\n${asList(whatIsAdded(chosen.agents))}\n\nNothing else on this computer changes, and you can take it out any time.\n`)
    return (await ask(`Add vibesquad to ${chosen.agents[0].name}?`, true)) ? chosen : null
  }
  say(`This adds a small helper in ${show(homeFolder())}, and the vibesquad plugin to the agents you pick.\n` +
    'Nothing else on this computer changes, and you can take it out any time.\n')
  const agents: AgentPlugin[] = []
  for (const one of chosen.agents) {
    const yes = await ask(`Add vibesquad to ${one.name}?`, true)
    if (yes === null) return null
    if (yes) agents.push(one)
  }
  return agents.length ? { ...chosen, agents } : null
}

const couldntAdd = ({ name }: AgentPlugin, { message }: Problem) =>
  message.startsWith(`vibesquad couldn't add itself to ${name}`) ? message : `vibesquad couldn't add itself to ${name}: ${message}`

/** The agents vibesquad can be added to without changing what isn't its own. Stops when that is none of them. */
function checkAgents(agents: AgentPlugin[]): { ready: AgentPlugin[]; failed: Failed } {
  const failed: Failed = { lines: [], needs: [] }
  const problems: Problem[] = []
  const ready = agents.filter((one) => {
    try {
      one.check()
      return true
    } catch (error) {
      const problem = explain(error)
      problems.push(problem)
      failed.lines.push(couldntAdd(one, problem))
      failed.needs.push(...problem.needs)
      return false
    }
  })
  if (!ready.length) throw problems[0]
  return { ready, failed }
}

/** Adds vibesquad to each agent. One that fails is said, and the others still get it. Stops when none of them got it. */
function addToAgents(agents: AgentPlugin[], version: string, failed: Failed) {
  const got: { agent: AgentPlugin; changed: boolean; off: boolean }[] = []
  const problems: Problem[] = []
  for (const one of agents) {
    try {
      got.push({ agent: one, ...one.add(version) })
    } catch (error) {
      const problem = explain(error)
      if (problem.detail) log('setup', problem.detail)
      problems.push(problem)
      failed = { lines: [...failed.lines, couldntAdd(one, problem)], needs: [...failed.needs, ...problem.needs] }
    }
  }
  if (!got.length) throw problems[0]
  return { got, failed }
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
      throw new Problem("This version of vibesquad doesn't run on this computer.", [], `The new copy didn't run: ${output}`)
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
    throw new Problem('vibesquad needs npm, which comes with Node. Get Node from https://nodejs.org, then run this again.', ['npm'])
  }
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|network/i.test(output)) {
    throw new Problem("vibesquad couldn't reach npm. Check your internet connection, then run this again.", ['Internet'], detail)
  }
  throw new Problem("npm couldn't get one of the parts vibesquad needs.", [], detail)
}

/** What to tell the person about an error, also one from the computer itself. */
export function explain(error: unknown): Problem {
  if (error instanceof Problem) return error
  const { code, message } = error as NodeJS.ErrnoException
  if (code === 'ENOSPC' || code === 'EDQUOT') return new Problem(FULL, [], message)
  if (code && ['EACCES', 'EPERM', 'EROFS', 'EEXIST', 'ENOENT', 'ENOTDIR', 'ELOOP'].includes(code)) {
    return new Problem(`vibesquad can't write in ${show(homeFolder())}. Check that folder, then run this again.`, [], message)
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
