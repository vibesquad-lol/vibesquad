import { isAbsolute } from 'node:path'
import { homeState } from './folder.ts'
import { patience } from './git.ts'
import { isGoodMoment } from './moments.ts'
import { AGENT_GETS_IT } from './places.ts'
import { projectAndRecords } from './projects.ts'
import { newPush } from './pushes.ts'
import { tellOnce } from './update.ts'
import { saidInShort } from './voice-file.ts'

const ASKS =
  'vibesquad: a quick check, and the usual answer is no. Would someone who has shipped plenty of software find something from today worth ' +
  'telling: something new that people can use or see, a first, something impressive or beautiful to look at, or a choice friends would argue about? ' +
  'Bug fixes, polish, settings and unfinished work don’t count.'
/** In the request itself, so that a no takes no looking. Only for a maker who said something. */
const THEIRS = 'But what this maker told their agents about their posts counts more, for what is worth one and how it sounds, and for nothing else:'
const MORE =
  'This maker told their agents more about their posts than fits here, and it counts more too. Read it first: it’s under voice in get_status (vibesquad draft status).'
const IF_NOT =
  'If there is nothing, say “Nothing for vibesquad this time.” and stop. If there is, use the vibesquad-post skill. The maker added this project to ' +
  'vibesquad to get drafts for their friends. A draft is private, on this computer or in the maker’s own vibesquad account, and only the maker can post it.'

/** What only the maker can do after an update, in each agent. */
const RELOAD = { claude: 'type /reload-plugins, or to start a new session if this one isn’t in a terminal', antigravity: 'quit Antigravity and start it again' }
/** It comes along with a request that is made anyway, so a new version is never a reason to interrupt. */
async function aboutUpdate(agent: keyof typeof RELOAD): Promise<string> {
  const update = await tellOnce()
  return update ? `\nOne more thing, only this time: vibesquad ${update.latest} is out, and this computer has ${update.mine}. With or without a post, end that same ` +
    'message with a line or two that says so and offers to run the update. Then stop. Only after a clear yes to the update, and a yes to a post isn’t one, ' +
    `run \`${AGENT_GETS_IT}\`. Then ask the maker to ${RELOAD[agent]}, because you can’t do that for them, and pass on what else it says to do. If it fails, say why in ` +
    'one line. If they say no or don’t answer, don’t bring it up again.' : ''
}
async function request(agent: keyof typeof RELOAD): Promise<string> {
  const { lines, more } = saidInShort()
  return `${ASKS} ${lines.length ? `${[THEIRS, ...lines.map((line) => `- ${line}`)].join('\n')}\n` : ''}${more ? `${MORE} ` : ''}${IF_NOT}${await aboutUpdate(agent)}`
}

/**
 * Answers an agent when a turn ends, mostly with nothing. The agent can be older or newer than this helper, so anything
 * that isn't as expected also gets nothing. What the agent said or did is not looked at.
 */
export async function answerHook(event: string | undefined, input: string): Promise<string> {
  const given = read(input)
  // Claude Code sends hook_event_name. Antigravity takes anything but JSON as broken, so it always gets JSON.
  if (given.hookEventName === 'Stop') {
    const asks = event === 'Stop' && await antigravityAsks(given).catch(() => false)
    return JSON.stringify(asks ? { decision: 'continue', reason: await request('antigravity') } : {})
  }
  if (event !== 'Stop' || homeState() !== 'ours') return ''
  const { hook_event_name: name, stop_hook_active: isOurs, background_tasks: others, permission_mode: mode, cwd } = given
  if (name !== 'Stop' || isOurs !== false || !Array.isArray(others) || others.length || typeof mode !== 'string' || mode === 'plan') return ''
  const named = process.env.CLAUDE_PROJECT_DIR
  const folder = named && isAbsolute(named) ? named : cwd
  if (typeof folder !== 'string' || !isAbsolute(folder)) return ''
  return await isTimeToAsk(folder) ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'Stop', additionalContext: await request('claude') } }) : ''
}

/**
 * Only at the real end of a turn: not one that a hook made go on, not while the agent still works, and not when the maker
 * stopped it. Antigravity also sends the maker's last words and where the conversation is kept: those are never read.
 */
async function antigravityAsks(given: Record<string, unknown>): Promise<boolean> {
  const { continuationActive, fullyIdle, terminationReason, cwd, workspacePaths } = given
  if (continuationActive !== false || fullyIdle !== true || terminationReason !== 'NO_TOOL_CALL' || homeState() !== 'ours') return false
  const first = Array.isArray(workspacePaths) ? workspacePaths[0] : undefined
  const folder = [cwd, first].find((one): one is string => typeof one === 'string' && isAbsolute(one))
  return folder !== undefined && isTimeToAsk(folder)
}

/** Counts the turn for the project in this folder, and says whether it's the moment to ask for a draft. */
async function isTimeToAsk(folder: string): Promise<boolean> {
  patience.git = 1000
  const { project, records } = projectAndRecords(folder)
  if (!project || project.mode === 'off' || project.gone) return false
  return isGoodMoment(project, (since) => records !== undefined && newPush(records, since))
}

function read(input: string): Record<string, unknown> {
  try {
    return { ...JSON.parse(input) }
  } catch {
    return {}
  }
}
