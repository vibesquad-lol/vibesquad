import { isAbsolute } from 'node:path'
import { homeState } from './folder.ts'
import { patience } from './git.ts'
import { isGoodMoment } from './moments.ts'
import { projectAndRecords } from './projects.ts'
import { newPush } from './pushes.ts'

const REQUEST =
  'vibesquad: this may be a good moment to share something. The maker added this project to vibesquad to get drafts for their friends. ' +
  'If today had something a friend would enjoy, write or update the draft with the vibesquad-post skill. A draft is private, on this computer ' +
  'or in the maker’s own vibesquad account, and only the maker can post it. If there’s nothing, say so in one line and stop.'

/**
 * Answers an agent when a turn ends, mostly with nothing. The agent can be older or newer than this helper, so anything
 * that isn't as expected also gets nothing. What the agent said or did is not looked at.
 */
export async function answerHook(event: string | undefined, input: string): Promise<string> {
  const given = read(input)
  // Claude Code sends hook_event_name. Antigravity takes anything but JSON as broken, so it always gets JSON.
  if (given.hookEventName === 'Stop') {
    const asks = event === 'Stop' && await antigravityAsks(given).catch(() => false)
    return JSON.stringify(asks ? { decision: 'continue', reason: REQUEST } : {})
  }
  if (event !== 'Stop' || homeState() !== 'ours') return ''
  const { hook_event_name: name, stop_hook_active: isOurs, background_tasks: others, permission_mode: mode, cwd } = given
  if (name !== 'Stop' || isOurs !== false || !Array.isArray(others) || others.length || typeof mode !== 'string' || mode === 'plan') return ''
  const named = process.env.CLAUDE_PROJECT_DIR
  const folder = named && isAbsolute(named) ? named : cwd
  if (typeof folder !== 'string' || !isAbsolute(folder)) return ''
  return await isTimeToAsk(folder) ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'Stop', additionalContext: REQUEST } }) : ''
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
