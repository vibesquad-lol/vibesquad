import {
  accessSync, chmodSync, chownSync, closeSync, constants, fstatSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync,
  rmSync, statSync, writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { agent, AGENTS, agentsHere, together, whereItIs, type AgentId, type AgentPlugin } from './agents.ts'
import { readJson, writeJson } from './files.ts'
import { homeState, installedVersion, kindOf } from './folder.ts'
import { addToList, takeFromList } from './json-text.ts'
import { holding } from './lock.ts'
import { log } from './log.ts'
import { GET_IT, places, Problem, show } from './places.ts'
import { tools, WAIT_TOOL } from './tools.ts'

// Whether an agent may write private drafts without asking each time. That is up to the maker, and it is kept in their
// own settings of that agent, so nothing there changes but the rules below.

/** An agent's rules, and how it reads the maker's own. */
type RuleSet = {
  agent: AgentId
  settingsFile(): string
  rules: string[]
  /** Also one that a version before or after this one added. */
  isOurs(rule: string): boolean
  /** If a rule in `ask` or `deny` is about this one of ours. */
  covers(rule: string, ours: string): boolean
  /** If a rule in `allow` makes this one of ours spare. */
  allows(rule: string, ours: string): boolean
  /** The rule for one of our tools, also one that isn't in `rules`. */
  tool(name: string): string
}

const PRIVATE = tools.filter(({ isPrivate }) => isPrivate).map(({ name }) => name)

const SKILL = 'Skill(vibesquad:vibesquad-post)'
const TOOL = 'mcp__plugin_vibesquad_vibesquad__'
const MCP = 'mcp(vibesquad_vibesquad/'
/** Antigravity's rules that are about all of our tools. */
const AGY_WIDE = ['mcp(*)', `${MCP}*)`]
const agyRule = (rule: string, ours: string) => rule === ours || AGY_WIDE.includes(rule)

export const RULE_SETS: Record<AgentId, RuleSet> = {
  claude: {
    agent: 'claude',
    settingsFile: () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json'),
    rules: [SKILL, ...PRIVATE.map((name) => TOOL + name)],
    isOurs: (rule) => rule === SKILL || rule.startsWith(TOOL),
    covers: claudeCovers,
    allows: claudeAllows,
    tool: (name) => TOOL + name,
  },
  antigravity: {
    agent: 'antigravity',
    settingsFile: () => join(homedir(), '.gemini/antigravity-cli/settings.json'),
    // Only Antigravity has the last one, and it only looks.
    rules: [...PRIVATE, WAIT_TOOL].map((name) => `${MCP}${name})`),
    isOurs: (rule) => rule.startsWith(MCP),
    covers: agyRule,
    allows: agyRule,
    tool: (name) => `${MCP}${name})`,
  },
}

/** Claude Code's settings can be moved, and Antigravity's can't. */
const ruleSetOf = (path: string) => (path === RULE_SETS.antigravity.settingsFile() ? RULE_SETS.antigravity : RULE_SETS.claude)
const nameOf = (rules: RuleSet) => agent(rules.agent).name

export const question = (agents: AgentPlugin[]) =>
  `May ${together(agents)} write private drafts, with pictures from this computer, and remember how you want your posts, without asking each time? Creating a project and posting will still ask.`
/** With `only`, for that one agent. */
export const draftsCommand = (which: 'allow' | 'ask', only?: AgentId) => `${show(places.launcher())} drafts ${which}${only ? ` ${only}` : ''}`

/** The agents vibesquad is in. When no agent answers, all of them, to say what their settings say. */
function agentsItIsIn(): AgentId[] {
  const found = agentsHere()
  return (found.length ? whereItIs(found).map(({ agent }) => agent) : AGENTS).map(({ id }) => id)
}

/** What was added to one settings file. `made` is how much of permissions.allow wasn't there before, and `isNew` that the file wasn't. */
type Added = { path: string; rules: string[]; made: number; isNew: boolean }

function allAdded(): Added[] {
  const files = homeState() === 'ours' ? readJson<{ files: Added[] }>(places.allowed())?.files : undefined
  return (Array.isArray(files) ? files : []).filter((one) => typeof one?.path === 'string' && isAbsolute(one.path) && Array.isArray(one.rules))
    .map(({ path, rules, made, isNew }) => ({
      path, rules: rules.filter((rule) => typeof rule === 'string' && ruleSetOf(path).isOurs(rule)), made: [1, 2].includes(made) ? made : 0, isNew: isNew === true,
    }))
}
function writeAdded(files: Added[]): void {
  if (files.length) writeJson(places.allowed(), { files })
  else rmSync(places.allowed(), { force: true })
}

const problem = (path: string, what: string) => new Problem(`${show(path)} ${what}, so vibesquad left it as it was.`)
const isFull = (error: unknown) => ['ENOSPC', 'EDQUOT'].includes((error as NodeJS.ErrnoException).code ?? '')
const cantChange = (path: string) => problem(path, 'can’t be changed')

type Permissions = { allow?: string[] } & Record<string, unknown>
type Settings = { real: string; text: string | null; permissions: Permissions }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Reads the maker's settings, also through a link. `text` is null when there are none. Stops at anything that isn't as expected. */
function read(path: string): Settings {
  if (!isAbsolute(path)) throw cantChange(path)
  if (kindOf(path) === 'nothing') return { real: path, text: null, permissions: {} }
  let real: string
  let bytes: Buffer
  try {
    real = realpathSync(path)
    // Reading a pipe would wait forever.
    if (kindOf(real) !== 'file') throw cantChange(path)
    bytes = readFileSync(real)
  } catch {
    throw cantChange(path)
  }
  const text = bytes.toString('utf8')
  let settings: unknown
  try {
    settings = JSON.parse(text)
  } catch {
    throw problem(path, 'isn’t valid JSON')
  }
  const permissions = isObject(settings) ? (Object.hasOwn(settings, 'permissions') ? settings.permissions : {}) : undefined
  const allow = isObject(permissions) && Object.hasOwn(permissions, 'allow') ? permissions.allow : []
  if (!isObject(permissions) || !Array.isArray(allow) || !allow.every((rule) => typeof rule === 'string') || !Buffer.from(text).equals(bytes)) {
    throw problem(path, 'has something else in it than vibesquad expects')
  }
  return { real, text, permissions }
}

const freshFile = (real: string) => `${real}.vibesquad-new`

/**
 * Replaces a settings file in one step, or makes it, or with null takes it away. `before` is what it was when we looked:
 * Claude Code and the maker write in it too, and what they wrote since stays.
 */
export function replaceFile(real: string, before: string | null, after: string | null): void {
  const fresh = freshFile(real)
  const checkSame = () => {
    const now = kindOf(real) === 'nothing' ? null : readFileSync(real, 'utf8')
    if (now !== before) throw problem(real, 'changed just now')
  }
  try {
    checkSame()
    if (after === null) return rmSync(real)
    // One that is only for reading could be replaced too, but someone made it that way.
    if (before !== null) accessSync(real, constants.W_OK)
    rmSync(fresh, { force: true })
    const file = openSync(fresh, 'wx', 0o600)
    try {
      writeFileSync(file, after)
      if (before !== null) {
        const { mode, uid, gid } = statSync(real)
        const mine = fstatSync(file)
        if (mine.uid !== uid || mine.gid !== gid) chownSync(fresh, uid, gid)
        chmodSync(fresh, mode & 0o7777)
      }
      fsyncSync(file)
    } finally {
      closeSync(file)
    }
    checkSame()
    // A link isn't made over a file that came in between.
    if (before === null) linkSync(fresh, real)
    else renameSync(fresh, real)
  } catch (error) {
    if (error instanceof Problem) throw error
    if (isFull(error)) throw error
    log('drafts', (error as Error).message)
    throw cantChange(real)
  } finally {
    removeFresh(real)
  }
}

function removeFresh(real: string): void {
  try {
    rmSync(freshFile(real), { force: true })
  } catch {
    // Its folder can't be written to, so nothing was made there either.
  }
}

/** Looks if the new text says what it should, and nothing else, before the maker's file gets it. */
function write({ real, text }: Settings, path: string, after: string, wanted: (settings: any) => unknown): void {
  if (!isDeepStrictEqual(JSON.parse(after), wanted(JSON.parse(text ?? '{}')))) throw cantChange(path)
  replaceFile(real, text, after)
}

const listIn = ({ permissions }: Settings, name: 'allow' | 'ask' | 'deny'): string[] => {
  const list = permissions[name]
  return (Array.isArray(list) ? list : []).filter((rule): rule is string => typeof rule === 'string')
}
/** The maker's own rules that the agent looks at before `allow`. */
const winning = (set: RuleSet, settings: Settings, name: 'ask' | 'deny') =>
  listIn(settings, name).filter((rule) => set.rules.some((ours) => set.covers(rule, ours)))

const nameAndRest = (rule: string): [string, string | undefined] => {
  const [, tool = '', what] = /^([^(]*)(?:\((.*)\))?$/.exec(rule) ?? []
  return [tool, what]
}
const matches = (pattern: string, name: string) =>
  new RegExp(`^${pattern.split(/\*+/).map((part) => part.replace(/\W/g, '\\$&')).join('.*')}$`).test(name)
/** `vibesquad *` is the name itself and all that starts with it and then has something else than a letter. */
function matchesSkill(what: string, name: string): boolean {
  const start = /^(.+?)(?: |:)\*$/.exec(what)?.[1]
  return matches(what, name) || name === start || name.startsWith(`${start}:`)
}

function claudeCovers(rule: string, ours: string): boolean {
  const [tool, what] = nameAndRest(rule)
  // Claude Code skips a rule for these tools with something between brackets.
  if (ours !== SKILL) return what === undefined && tool !== '' && (matches(tool, ours) || ours.startsWith(`${tool}__`))
  return matches(tool, 'Skill') && ['vibesquad:vibesquad-post', 'vibesquad-post'].some((name) => matchesSkill((what ?? '*').replace(/^skill:/, ''), name))
}

/** Claude Code takes fewer wide rules in `allow` than in `ask` and `deny`. */
function claudeAllows(rule: string, ours: string): boolean {
  if (rule === ours) return true
  const [tool, what] = nameAndRest(rule)
  if (ours === SKILL) return tool === 'Skill' && matchesSkill(what ?? '*', 'vibesquad:vibesquad-post')
  return what === undefined && (tool === TOOL.slice(0, -2) || (tool.startsWith(TOOL) && matches(tool, ours)))
}
const allowed = (set: RuleSet, rules: string[], ours: string) => rules.some((rule) => set.allows(rule, ours))
const missingFrom = (set: RuleSet, rules: string[]) => set.rules.filter((ours) => !allowed(set, rules, ours))

/** What vibesquad added to this file that is still there. */
function addedTo(path: string, settings: Settings): string[] {
  const rules = allAdded().find((one) => one.path === path)?.rules ?? []
  return rules.filter((rule) => listIn(settings, 'allow').includes(rule))
}

const askFirst = (name: string, asks: string[]) => `${name} will keep asking first, because of a rule of your own in permissions.ask: ${asks.join(', ')}`
const wontUse = (name: string, denies: string[]) =>
  `${name} won’t use all of vibesquad, because of a rule of your own in permissions.deny: ${denies.join(', ')}`

/** `blocked` is when the maker's own settings keep the agent from a part of it. */
export type Drafts = 'allow' | 'ask' | 'blocked'

/** What each agent does now, as far as the maker's own settings say, and how to change that when our command can. */
export const describeDrafts = (agents: AgentId[] = agentsItIsIn()) => agents.map((id) => describeOne(RULE_SETS[id]))

/** One word for all of them: the one that asks or holds back the most. */
export const draftsOf = (all: { drafts: Drafts }[]): Drafts =>
  (['blocked', 'ask'] as const).find((drafts) => all.some((one) => one.drafts === drafts)) ?? (all.length ? 'allow' : 'ask')

function describeOne(set: RuleSet): { drafts: Drafts; line: string } {
  const name = nameOf(set)
  const asks = { drafts: 'ask', line: `${name} asks before it writes a draft. To change that: ${draftsCommand('allow', set.agent)}` } as const
  const path = set.settingsFile()
  let settings: Settings
  try {
    settings = read(path)
  } catch {
    // The agent doesn't use a file that it can't read either.
    return asks
  }
  const [own, denied] = [winning(set, settings, 'ask'), winning(set, settings, 'deny')]
  if (denied.length) return { drafts: 'blocked', line: wontUse(name, denied) }
  if (own.length) return { drafts: 'ask', line: askFirst(name, own) }
  const rules = listIn(settings, 'allow')
  const missing = missingFrom(set, rules)
  // This one asks nothing without its rule: it isn't used then.
  if (lacksOnlyWait(set, missing)) {
    return { drafts: 'allow', line: `${name} may write private drafts without asking. When you post one, it says so with your next message. To let it say so right away: ${draftsCommand('allow', set.agent)}` }
  }
  // The rules from before an update that brought another tool.
  if (missing.length && !missing.includes(set.tool('preview_draft')) && !missing.includes(SKILL)) {
    return { drafts: 'ask', line: `${name} may write private drafts without asking, but still asks before a part of it. To change that: ${draftsCommand('allow', set.agent)}` }
  }
  if (missing.length) return asks
  const ours = addedTo(path, settings)
  const without = [...rules]
  for (const rule of ours) without.splice(without.lastIndexOf(rule), 1)
  if (!missingFrom(set, without).length) {
    return { drafts: 'allow', line: `${name} may write private drafts without asking, because of rules of your own in ${show(path)}.` }
  }
  return { drafts: 'allow', line: `${name} may write private drafts without asking. To change that: ${draftsCommand('ask')}` }
}

const lacksOnlyWait = (set: RuleSet, missing: string[]) => missing.length === 1 && missing[0] === set.tool(WAIT_TOOL)

/**
 * True once on this computer: when the maker allowed drafts in Antigravity before it could wait for a post, so that they can
 * be offered the rest. It's written down before anyone is told, by making a file that can be made only once.
 */
export function claimOffer(): boolean {
  const set = RULE_SETS.antigravity
  try {
    if (homeState() !== 'ours') return false
    const settings = read(set.settingsFile())
    if (winning(set, settings, 'ask').length || winning(set, settings, 'deny').length || !lacksOnlyWait(set, missingFrom(set, listIn(settings, 'allow')))) return false
    writeFileSync(places.offered(), '{}', { mode: 0o600, flag: 'wx' })
    return true
  } catch {
    return false
  }
}

export function hasRules(id: AgentId): boolean {
  const set = RULE_SETS[id]
  try {
    return !missingFrom(set, listIn(read(set.settingsFile()), 'allow')).length
  } catch {
    return false
  }
}

/** Whether Antigravity waits for a post without a question first. A question would come right after the draft, for something they never asked for. */
export function mayWait(): boolean {
  const set = RULE_SETS.antigravity
  try {
    const settings = read(set.settingsFile())
    const rule = set.tool(WAIT_TOOL)
    return allowed(set, listIn(settings, 'allow'), rule) && ![...listIn(settings, 'ask'), ...listIn(settings, 'deny')].some((one) => set.covers(one, rule))
  } catch {
    return false
  }
}

const OTHERS = { setup_project: 'creating a project', submit_draft: 'posting' }
/** What still asks, also when the maker has wider rules than ours. */
function aboutTheRest(set: RuleSet, settings: Settings): string {
  const free = Object.entries(OTHERS).filter(([name]) =>
    allowed(set, listIn(settings, 'allow'), set.tool(name)) && !listIn(settings, 'ask').some((rule) => set.covers(rule, set.tool(name))))
  if (!free.length) return 'Creating a project and posting still ask.'
  const why = listIn(settings, 'allow').filter((rule) => free.some(([name]) => set.allows(rule, set.tool(name))))
  return `It doesn’t ask before ${free.map(([, words]) => words).join(' and ')} either, because of a rule of your own: ${why.join(', ')}`
}

async function alone<T>(work: () => T): Promise<T> {
  const check = () => {
    if (!installedVersion()) throw new Problem(`vibesquad isn't set up on this computer. To set it up, run: ${GET_IT}`)
  }
  check()
  return holding(places.lock(), () => {
    check()
    return work()
  })
}

/**
 * Call it only after the maker said yes to `question` for these agents, or to `drafts allow`, which is for every agent
 * vibesquad is in. Returns what to tell them.
 */
export const allowDrafts = (agents?: AgentId[]): Promise<string> => alone(() => {
  // Rules go only in an agent that is on this computer.
  const ids = agents ?? whereItIs(agentsHere()).map(({ agent }) => agent.id)
  if (!ids.length) throw new Problem('vibesquad couldn’t find Claude Code or Antigravity on this computer, so nothing was changed.')
  const lines: string[] = []
  const failed: unknown[] = []
  let canUndo = false
  for (const id of ids) {
    try {
      const { said, added } = allowIn(RULE_SETS[id])
      lines.push(...said)
      canUndo ||= added
    } catch (error) {
      // A disk that is full stops it all.
      if (!(error instanceof Problem)) throw error
      lines.push(error.message)
      failed.push(error)
    }
  }
  if (canUndo) lines.push(`To undo it: ${draftsCommand('ask')}`)
  if (failed.length === 1 && ids.length === 1) throw failed[0]
  if (failed.length) throw new Problem(lines.join('\n'))
  return lines.join('\n')
})

/** `added` when there are rules of ours in its file now. */
function allowIn(set: RuleSet): { said: string[]; added: boolean } {
  const path = set.settingsFile()
  const settings = read(path)
  const { allow = [] } = settings.permissions
  const missing = missingFrom(set, allow)
  if (missing.length) addRules(path, settings, allow, missing)
  const name = nameOf(set)
  const [asks, denies] = [winning(set, settings, 'ask'), winning(set, settings, 'deny')]
  const but = [...(asks.length ? [askFirst(name, asks)] : []), ...(denies.length ? [wontUse(name, denies)] : [])]
  return {
    said: [
      `${missing.length ? 'The rules for that are' : 'The rules for that were already'} in ${show(path)}.`,
      ...(but.length ? but : [`${name} may write private drafts without asking now. ${aboutTheRest(set, settings)}`]),
    ],
    added: missing.length > 0 || addedTo(path, settings).length > 0,
  }
}

function addRules(path: string, settings: Settings, allow: string[], missing: string[]): void {
  const added = addToList(settings.text ?? '{}\n', ['permissions', 'allow'], missing)
  const before = allAdded()
  const known = before.find((one) => one.path === path)
  // First, so that a stop in between leaves no rules that nobody knows are ours.
  writeAdded([...before.filter((one) => one !== known), {
    path, rules: [...(known?.rules ?? []).filter((rule) => allow.includes(rule)), ...missing],
    made: Math.max(known?.made ?? 0, added.made), isNew: settings.text === null || !!known?.isNew,
  }])
  try {
    if (settings.text === null) mkdirSync(dirname(path), { recursive: true })
    write(settings, path, added.text, (was) => ({ ...was, permissions: { ...was.permissions, allow: [...allow, ...missing] } }))
  } catch (error) {
    writeAdded(before)
    throw error instanceof Problem || isFull(error) ? error : cantChange(path)
  }
}

/** Takes out the rules that vibesquad added. Returns what to tell the maker. */
export async function askEachTime(): Promise<string> {
  const left = await alone(takeRulesOut)
  if (left.length) throw new Problem(left.join('\n'))
  return describeDrafts().map(({ line }) => line).join('\n')
}

/** Returns a line for each file where that didn't work. Call it while nothing else can change our folder. */
export function takeRulesOut(): string[] {
  const left: string[] = []
  const stay: Added[] = []
  const all = allAdded()
  for (const added of all) {
    const { path, rules, made, isNew } = added
    try {
      const settings = read(path)
      removeFresh(settings.real)
      const { allow = [] } = settings.permissions
      const there = rules.filter((rule) => allow.includes(rule))
      if (settings.text === null) continue
      const after = takeFromList(settings.text, ['permissions', 'allow'], there, made)
      // Someone can have put a link there since, and then the file isn't the one that we made.
      if (isNew && /^\s*\{\s*\}\s*$/.test(after) && kindOf(path) === 'file') replaceFile(settings.real, settings.text, null)
      else if (after !== settings.text) write(settings, path, after, (was) => wantedWithout(was, there, made))
    } catch (error) {
      stay.push(added)
      const why = error instanceof Problem ? error.message : cantChange(path).message
      left.push(`${why} To let ${nameOf(ruleSetOf(path))} ask again, take these out of permissions.allow there: ${rules.join(', ')}`)
    }
  }
  try {
    if (all.length) writeAdded(stay)
  } catch {
    // It names rules that aren't there any more, and those are skipped the next time.
  }
  return left
}

function wantedWithout(settings: { permissions: Permissions }, rules: string[], made: number): object {
  const { allow: before, ...others } = settings.permissions ?? {}
  const allow = [...before ?? []]
  for (const rule of rules) allow.splice(allow.lastIndexOf(rule), 1)
  if (allow.length || (before && made < 1)) return { ...settings, permissions: { ...others, allow } }
  if (Object.keys(others).length || made < 2) return { ...settings, permissions: others }
  const { permissions: _permissions, ...rest } = settings
  return rest
}
