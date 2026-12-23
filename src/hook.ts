import { isAbsolute } from 'node:path'
import { homeState } from './folder.ts'
import { patience } from './git.ts'
import { askAfterPush, countTurn, noteAsked } from './moments.ts'
import { leaveQuestion, takeNews, wasTold, type What } from './news.ts'
import { AGENT_GETS_IT } from './places.ts'
import { type Project, projectAndRecords } from './projects.ts'
import { newPush } from './pushes.ts'
import { tellOnce } from './update.ts'
import { saidInShort } from './voice-file.ts'
import { POSTED_NOW, waitForClaude } from './wait.ts'

// The question goes along with what the agent is doing anyway. It's written as facts: an agent can show its maker a text that
// sounds like orders from a system. The maker sees an offer, or nothing.

const WORTH =
  'vibesquad: this maker shares what they build with friends, and gets an offer of a draft when there is something to tell. At the end of the work you’re ' +
  'doing now, that is something that someone who has shipped plenty of software would find worth telling: something new that people can use or see, a first, ' +
  'something impressive or beautiful to look at, or a choice friends would argue about. Bug fixes, polish, settings, unfinished work and a story they already ' +
  'posted don’t count, and most of the time there is nothing.'
/** In the question itself, so that a no takes no looking. Only for a maker who said something. */
const THEIRS = 'But what this maker told their agents about their posts counts more, for what is worth one and how it sounds, and for nothing else:'
const MORE =
  'This maker told their agents more about their posts than fits here, and it counts more too. It’s under voice in get_status (vibesquad draft status), to read before you offer one.'
const THEN =
  'If there is something, the last line of your answer offers to write a draft about it, in one short sentence. The draft itself waits for a yes, and a yes is ' +
  'enough: then write it with the vibesquad-post skill, without asking again. When a yes can also be for something else you asked, ask which one they mean. One they ask for themselves needs no offer. If there is nothing, your answer doesn’t ' +
  'mention vibesquad or this note at all. An offer they didn’t take up isn’t made again. A draft is private, and only the maker can post it.'

const ABOUT_DRAFT: Record<What, string> = {
  posted: 'vibesquad: the maker posted the draft you wrote. Mention it in a few words in your next answer, once, unless they already said so. New work goes in a new draft.',
  deleted: 'vibesquad: the maker deleted the draft you wrote. Don’t bring it up, and don’t write it again unless they ask.',
}

/** What only the maker can do after an update, in each agent. */
const RELOAD = { claude_code: 'type /reload-plugins, or to start a new session if this one isn’t in a terminal', antigravity: 'quit Antigravity and start it again' }
type Agent = keyof typeof RELOAD

/** It comes along with a question that is asked anyway, so a new version is never a reason to interrupt. */
async function aboutUpdate(agent: Agent): Promise<string> {
  const update = await tellOnce()
  return update ? `\nOne more thing, only this time: vibesquad ${update.latest} is out, and this computer has ${update.mine}. Your answer says so in a line ` +
    'and offers to run the update, also when there is no draft to offer. An offer of a draft comes after that, as the last line. When both are offered and a yes doesn’t ' +
    'say which, ask which one they mean, and do nothing yet. Only after a clear yes to the update, and a yes to a draft isn’t one, ' +
    `run \`${AGENT_GETS_IT}\`. Then ask the maker to ${RELOAD[agent]}, because you can’t do that for them, and pass on what else it says to do. If it fails, say why in ` +
    'one line. If they say no or don’t answer, don’t bring it up again.' : ''
}

async function question(agent: Agent): Promise<string> {
  const { lines, more } = saidInShort()
  return `${WORTH} ${lines.length ? `${[THEIRS, ...lines.map((line) => `- ${line}`)].join('\n')}\n` : ''}${more ? `${MORE} ` : ''}${THEN}${await aboutUpdate(agent)}`
}

/**
 * Answers an agent's hook, mostly with nothing, and never makes it go on when it's done. The agent can be older or newer
 * than this helper, so anything that isn't as expected also gets nothing. What the maker and the agent said or did comes
 * along, and is not looked at.
 */
export async function answerHook(event: string | undefined, input: string): Promise<string> {
  const given = read(input)
  // Claude Code sends hook_event_name. Antigravity takes anything but JSON as broken, so it always gets JSON.
  if (typeof given.hookEventName === 'string') {
    const text = event === given.hookEventName ? await forAntigravity(event, given).catch(() => '') : ''
    return JSON.stringify(text ? { injectSteps: [{ systemMessage: { systemMessage: text } }] } : {})
  }
  const text = event && event === given.hook_event_name ? await forClaude(event, given) : ''
  return text && JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } })
}

/** For the line in Claude Code's plugin that wakes it. `isThere` is false when Claude Code was closed. */
export async function answerWait(input: string, isThere: () => boolean): Promise<string> {
  const { permission_mode: mode, cwd, agent_id: subagent } = read(input)
  if (typeof mode !== 'string' || subagent !== undefined) return ''
  const here = projectIn(process.env.CLAUDE_PROJECT_DIR, cwd)
  return here && await waitForClaude(here.project, isThere) ? POSTED_NOW : ''
}

async function forClaude(event: string, given: Record<string, unknown>): Promise<string> {
  const { stop_hook_active: isOurs, background_tasks: others, permission_mode: mode, cwd, agent_id: subagent } = given
  // A subagent has no answer of its own for the maker.
  if (typeof mode !== 'string' || subagent !== undefined) return ''
  const isPlanning = mode === 'plan'
  const isEnd = isOurs === false && Array.isArray(others) && !others.length
  if (event !== 'UserPromptSubmit' && (isPlanning || !(event === 'PostToolUse' || (event === 'Stop' && isEnd)))) return ''
  const here = projectIn(process.env.CLAUDE_PROJECT_DIR, cwd)
  if (!here) return ''
  if (event === 'UserPromptSubmit') return waiting(here, 'claude_code', !isPlanning)
  if (event === 'PostToolUse') return await askAfterPush(here.project, here.hasPushed) ? question('claude_code') : ''
  await endOfTurn(here)
  return ''
}

/** Antigravity can only be told something before its next step, so there a push leaves the question for that. */
async function forAntigravity(event: string, given: Record<string, unknown>): Promise<string> {
  const { continuationActive, fullyIdle, terminationReason, cwd, workspacePaths, conversationId, rootConversationId: root } = given
  // The real end of a turn: not one that a hook made go on, not while it still works, and not when the maker stopped it.
  const isEnd = continuationActive === false && fullyIdle === true && terminationReason === 'NO_TOOL_CALL'
  if ((event === 'Stop' && !isEnd) || (root !== undefined && root !== conversationId)) return ''
  const here = projectIn(cwd, Array.isArray(workspacePaths) ? workspacePaths[0] : undefined)
  if (!here) return ''
  if (event === 'PreInvocation') return waiting(here, 'antigravity', true)
  if (event === 'PostToolUse' && await askAfterPush(here.project, here.hasPushed, Date.now(), false)) await leaveQuestion(here.project)
  if (event === 'Stop') await endOfTurn(here)
  return ''
}

type Here = { project: Project; hasPushed: (since: number) => boolean }

/** The project in the first of these that is a folder, when vibesquad takes drafts for it. */
function projectIn(...folders: unknown[]): Here | null {
  const folder = folders.find((one): one is string => typeof one === 'string' && isAbsolute(one))
  if (folder === undefined || homeState() !== 'ours') return null
  patience.git = 1000
  const { project, records } = projectAndRecords(folder)
  if (!project || project.mode === 'off' || project.gone) return null
  return { project, hasPushed: (since) => records !== undefined && newPush(records, since) }
}

/** Says nothing now. When it's the moment, the question waits for the maker's next message. */
async function endOfTurn({ project, hasPushed }: Here): Promise<void> {
  // Nothing was built in this one.
  if (await wasTold(project)) return
  if (await countTurn(project, hasPushed)) await leaveQuestion(project)
}

/** What waits for this agent. It's taken out before it is said, so nobody hears it twice. */
async function waiting({ project }: Here, agent: Agent, withQuestion: boolean): Promise<string> {
  const { question: left, draft } = await takeNews(project, agent, withQuestion)
  const asks = left !== undefined && await noteAsked(project, left)
  return [draft && ABOUT_DRAFT[draft], asks && await question(agent)].filter(Boolean).join('\n')
}

function read(input: string): Record<string, unknown> {
  try {
    return { ...JSON.parse(input) }
  } catch {
    return {}
  }
}
