import { AUDIENCES } from '@vibesquad/core'
import { aboutVideo, type Answer, type Args, changed, givingBack, lastDraft, needProject, refresh, workingQuietly } from './answers.ts'
import { checkReachable, isConnected } from './api.ts'
import { openBrowser } from './browser.ts'
import { accountName, newLink, wasJustConnected } from './connect.ts'
import { ensureDesk } from './desk.ts'
import { currentDraft, type Draft, fingerprint, forgetDraft } from './drafts.ts'
import type { Project } from './projects.ts'
import { draftPage, markReady, postPage, sync, type Synced } from './site.ts'
import { holdWaiting } from './wait.ts'
import { refusal, type Word, wordOf } from './words.ts'

const LOOK_EVERY = 2000
/** Another agent has the project just now, or git is slow. */
const PASSING: (Word | undefined)[] = ['busy', 'git_slow']

export async function submitDraft(args: Args, folder: string): Promise<Answer> {
  const project = needProject(folder)
  const letGo = holdWaiting(project)
  try {
    return await submit(project, args, folder)
  } finally {
    letGo()
  }
}

async function submit(project: Project, { version }: Args, folder: string): Promise<Answer> {
  const until = Date.now() + waitTime()
  let answer = await workingQuietly(project, folder, (project) => offer(project, version!), Math.max(5000, waitTime() - 10_000))
  if (answer.ok && answer.state !== 'posted') {
    const opened = await openBrowser(String(answer.url))
    while (answer.ok && answer.state !== 'posted' && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(LOOK_EVERY, Math.max(0, until - Date.now()))))
      // The desk can be busy sending it, so this doesn't wait for its turn before there is something to see.
      if (!isConnected() || !currentDraft(project)?.site?.ready) continue
      const later = await workingQuietly(project, folder, (project) => check(project, version!), Math.max(1000, until - Date.now()))
        .catch((error) => {
          if (PASSING.includes(wordOf(error))) return null
          throw error
        })
      // The page is open, and this one knows enough.
      if (!later) break
      answer = later
    }
    if (!opened && answer.ok && answer.state !== 'posted') answer.next += ' The browser didn’t open by itself, so give them the url.'
  }
  if (!answer.ok) return givingBack(project, folder, answer)
  const connectedJustNow = await wasJustConnected()
  return givingBack(project, folder, {
    ...answer, connectedJustNow, ...(connectedJustNow && { connectedTo: accountName() }),
    next: answer.next + (connectedJustNow ? ' This computer was just connected to the account under connectedTo. Tell the maker which one that is.' : ''),
  })
}

const waitTime = () => {
  const seconds = Number(process.env.VIBESQUAD_WAIT ?? 45)
  return (seconds >= 0 && seconds <= 45 ? seconds : 45) * 1000
}

const isPosted = (draft: Draft): Answer => ({
  ok: true, state: 'posted', url: postPage(draft), seenBy: AUDIENCES[draft.site!.audience], next: 'The maker posted it. New work goes in a new draft.',
})
const isWaiting = (draft: Draft): Answer => ({
  ok: true, state: 'waiting_for_post', url: draftPage(draft), seenBy: AUDIENCES[draft.site!.audience],
  next: 'The draft is in the maker’s browser, and only they can post it. Tell them it’s there. Nothing more is needed from you.' + aboutVideo(draft),
})

/** Gets the draft ready on the site, or makes a link to connect this computer first. */
async function offer(project: Project, version: string): Promise<Answer> {
  const { draft, why } = await refresh(project, lastDraft(project))
  const wasDisconnected = why === 'disconnected'
  if (!draft) throw refusal('no_draft')
  if (draft.site?.posted) return isPosted(draft)
  if (fingerprint(draft) !== version) return changed(draft)
  for (let tries = 0; ; tries++) {
    if (!isConnected()) return connectFirst(project, wasDisconnected)
    const synced: Synced = draft.site?.handEdited ? { at: 'site' } : await sync(project, draft, { looked: tries === 0 })
    if (synced.at === 'closed' && synced.draft.site!.posted) return isPosted(synced.draft)
    if (synced.at === 'changed' || synced.at === 'closed') return changed(synced.draft)
    if (synced.at === 'gone') {
      forgetDraft(project, draft)
      throw refusal('no_draft')
    }
    if (synced.at === 'here') {
      if (isConnected()) throw refusal(synced.why)
      return connectFirst(project, synced.why === 'disconnected')
    }
    // A picture that only the site had can't go along to a new draft.
    if (fingerprint(draft) !== version) return changed(draft)
    try {
      await markReady(project, draft)
      return isWaiting(draft)
    } catch (error) {
      if (!isConnected()) return connectFirst(project, wordOf(error) === 'disconnected')
      // Someone changed it just now.
      if (wordOf(error) !== 'draft_changed' || tries > 2) throw error
      if (draft.site?.handEdited) await refresh(project, draft)
      if (fingerprint(draft) !== version) return changed(draft)
    }
  }
}

async function connectFirst(project: Project, wasDisconnected: boolean): Promise<Answer> {
  // The page would not load, and the maker would be told to look at it.
  await checkReachable()
  const { port } = await ensureDesk()
  return {
    ok: true, state: 'waiting_to_connect', url: await newLink(project.id, port), seenBy: null,
    next: (wasDisconnected ? 'This computer was disconnected from the maker’s account, so it has to be connected again. ' : '') +
      'The maker’s browser asks them to connect this computer to their account. Then the draft goes up by itself, and they can post it there. Tell them that. ' +
      'The url is for one browser: when a second one opens it, it stops working in both. So don’t open it yourself. You don’t have to wait.',
  }
}

/** How it is a moment later. */
async function check(project: Project, version: string): Promise<Answer> {
  const saved = currentDraft(project)
  const { draft, why } = saved ? await refresh(project, saved) : {}
  if (!draft) throw refusal('draft_gone')
  if (why === 'helper_too_old') throw refusal(why)
  if (draft.site?.posted) return isPosted(draft)
  if (!draft.site?.handEdited && fingerprint(draft) !== version) return changed(draft)
  return isWaiting(draft)
}
