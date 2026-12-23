import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { type Agent } from '@vibesquad/core'
import { currentDraft } from './drafts.ts'
import { readJson, writeJson } from './files.ts'
import { hasNews, leaveOver, takePosted } from './news.ts'
import { type Project, projectPath } from './projects.ts'

// Waiting until the maker posts the draft, so that an agent that has nothing to do hears it then and not with their next
// message. It only looks at what watch.ts leaves in news.ts, so it asks the site nothing. When it goes wrong or ends, that
// next message is still there.

type Id = Pick<Project, 'id'>
const EVERY = 500
/** After this long, the next message is soon enough. The hook's own timeout is a minute more. */
const LIMIT = 30 * 60_000
/** How long Antigravity's wait stays after that for a next message. What waits in news.ts is dropped after a day. */
const REST = 12 * 60 * 60_000
/** submit_draft looks for 45 seconds at most. */
const HOLD = 60_000

export const POSTED_NOW =
  'vibesquad: the maker posted the draft you wrote. Say so in one short line, unless you or they already did, and nothing else about vibesquad. ' +
  'If you were in the middle of something, go on with it. New work goes in a new draft.'
/** For an agent that can only be woken by something it started. */
export const AGENT_WAITS =
  'Then call wait_for_post, once. It goes on in the background and tells you when they post it. Don’t wait for it, check on it or mention it.'

/** For a maker whose rules are from before the wait. `command` adds the one that is missing. */
export const AGENT_OFFERS = (command: string) =>
  'One more thing, only this time: with one more permission from the maker, you can tell them right away when they posted a draft. Offer that in the last line ' +
  'of your message with the draft: “Want me to tell you right away when your draft is posted? That needs one more permission.” ' +
  `Only after a clear yes to that, run \`${command}\`, and then call wait_for_post, once. It goes on in the background: don’t wait for it, check on it or mention it. ` +
  'A yes to this isn’t a yes to posting. When it can be for either, ask which one they mean. If they say no or don’t answer, don’t bring it up again.'

/** Who waits for this project's draft. A tool that will say itself what happened is `tool`. */
const file = ({ id }: Id) => projectPath(id, 'wait.json')
const waits = (project: Id) => readJson<{ by?: string; at?: number }>(file(project)) ?? {}

/** While a tool looks for itself: Claude's wait ends, and Antigravity's waits for what is returned to be called. */
export function holdWaiting(project: Id): () => void {
  writeJson(file(project), { by: 'tool', at: Date.now() })
  return () => {
    if (waits(project).by === 'tool') rmSync(file(project), { force: true })
  }
}
function isHeld(project: Id): boolean {
  const { by, at = 0 } = waits(project)
  return by === 'tool' && Math.abs(Date.now() - at) < HOLD
}

/** The draft first: its news is there before it is closed. */
async function look(project: Id, agent: Agent): Promise<'posted' | 'open' | 'closed'> {
  const draft = currentDraft(project)
  // Another program has the file for a moment. The next look is soon.
  const isPosted = await takePosted(project, agent).catch(() => null)
  return isPosted ? 'posted' : isPosted === null || (draft && !draft.site?.posted) ? 'open' : 'closed'
}

/** True when the maker posted it and Claude should say so now. A newer wait takes over from this one. */
export async function waitForClaude(project: Id, isThere: () => boolean, limit = LIMIT): Promise<boolean> {
  const mine = randomUUID()
  const until = Date.now() + limit
  const isMine = () => waits(project).by === mine
  writeJson(file(project), { by: mine })
  try {
    while (Date.now() < until && isThere() && isMine()) {
      const now = await look(project, 'claude_code')
      if (now !== 'open') return now === 'posted'
      await sleep(EVERY)
    }
    return false
  } finally {
    if (isMine()) rmSync(file(project), { force: true })
  }
}

/**
 * Antigravity starts a turn whenever this ends. So without a post it ends only in a turn that is going on anyway: after a
 * tool said what happened, or when the hook took out what was left for the maker's next message. After `rest` it ends anyway:
 * a run without a next message would go on for as long as this does.
 */
export async function waitForAntigravity(project: Id, signal: AbortSignal, limit = LIMIT, rest = REST): Promise<'posted' | 'over'> {
  const until = Date.now() + limit
  let isLate = false
  while (!signal.aborted && Date.now() < until + rest) {
    if (!isHeld(project)) {
      const now = await look(project, 'antigravity')
      if (now === 'posted') return now
      if ((isLate || now === 'closed') && !hasNews(project)) return 'over'
      if (!isLate && Date.now() >= until) await leaveOver(project).then(() => { isLate = true }, () => {})
    }
    await sleep(EVERY)
  }
  return 'over'
}
