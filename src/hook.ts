import { isAbsolute } from 'node:path'
import { homeState } from './folder.ts'
import { patience } from './git.ts'
import { isGoodMoment } from './moments.ts'
import { projectAndRecords } from './projects.ts'
import { newPush } from './pushes.ts'

const REQUEST =
  'VibeSquad: this may be a good moment to share something. The maker added this project to VibeSquad to get drafts for their friends. ' +
  'If today had something a friend would enjoy, write or update the draft with the vibesquad-post skill. A draft is private, on this computer ' +
  'or in the maker’s own VibeSquad account, and only the maker can post it. If there’s nothing, say so in one line and stop.'

/**
 * Answers Claude Code when a turn ends, mostly with nothing. The agent can be older or newer than this helper, so anything
 * that isn't as expected also gets nothing. What the agent said or did is not looked at.
 */
export async function answerHook(event: string | undefined, input: string): Promise<string> {
  if (event !== 'Stop' || homeState() !== 'ours') return ''
  const { hook_event_name: name, stop_hook_active: isOurs, background_tasks: others, permission_mode: mode, cwd } = read(input)
  if (name !== 'Stop' || isOurs !== false || !Array.isArray(others) || others.length || typeof mode !== 'string' || mode === 'plan') return ''
  const named = process.env.CLAUDE_PROJECT_DIR
  const folder = named && isAbsolute(named) ? named : cwd
  if (typeof folder !== 'string' || !isAbsolute(folder)) return ''

  patience.git = 1000
  const { project, records } = projectAndRecords(folder)
  if (!project || project.mode === 'off' || project.gone) return ''
  if (!await isGoodMoment(project, (since) => records !== undefined && newPush(records, since))) return ''
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'Stop', additionalContext: REQUEST } })
}

function read(input: string): Record<string, unknown> {
  try {
    return { ...JSON.parse(input) }
  } catch {
    return {}
  }
}
