import { places, show, UPDATE_IT } from '../places.ts'
import type { Agent } from '@vibesquad/core'
import type { Word } from '../words.ts'
import { escape, pinkPage } from './page.ts'

// `onlyConnects`: the link came from setup, with no project and no draft.
export const workingPage = (agents: Agent[], onlyConnects = false) => pinkPage({ agents, refresh: true,
  ...(onlyConnects ? { headline: 'Connecting this computer to your vibesquad account…' }
    : { headline: 'Getting your draft ready.', text: 'This only takes a moment. Then you can look at it and post it.' }),
})

const SAFE = 'Your draft is safe on this computer.'
const AGAIN = 'Ask your agent to post it again.'
const UPDATE = `Run “${UPDATE_IT}” in a terminal and restart your agent. Then ask your agent to post it again.`
type Why = [headline: string, text: string]

/** These can pass, so their page has a button to try again. */
const passing: Partial<Record<Word, Why>> = {
  offline: ['vibesquad can’t be reached.', `${SAFE} Check your internet, then try again.`],
  try_later: ['That didn’t work.', `Something went wrong on vibesquad’s side. ${SAFE} Wait a minute, then try again.`],
  slow_down: ['That was a lot at once.', `${SAFE} Wait a minute, then try again.`],
  busy: ['Your agent is still working on it.', `${SAFE} Wait until your agent is done, then try again.`],
  draft_changed: ['Your draft just changed.', 'Try again to see it as it is now.'],
  too_many_computers: ['You have ten computers connected.', `${SAFE} Disconnect one in Settings, then try again.`],
  agent_off: ['Drafting is off for this project.', `${SAFE} Turn it on in the project’s settings, then try again.`],
  wrong_day: ['The date on this computer looks wrong.', `${SAFE} Set the clock, then try again.`],
  no_file: ['A picture is missing.', 'It isn’t on this computer any more, so it was taken out of your draft. Try again to go on without it, or ask your agent to add it again.'],
  private_data_in_picture: ['A picture has private information in it.', 'It wasn’t sent, and was taken out of your draft. Try again to go on without it, or ask your agent to use another one.'],
  wrong_kind: ['A picture can’t be used.', 'It was taken out of your draft. Try again to go on without it, or ask your agent to use another one.'],
  too_big: ['A picture is too big.', 'It was taken out of your draft. Try again to go on without it, or ask your agent to make it smaller.'],
}
const final: Partial<Record<Word, Why>> = {
  disconnected: ['This computer was disconnected.', `${SAFE} ${AGAIN}`],
  suspended: ['Your account is paused.', `${SAFE} Write to support@vibesquad.lol.`],
  enough_for_today: ['That’s it for today.', `Your account reached today’s limit. ${SAFE} Ask your agent to post it again tomorrow.`],
  other_draft: ['You already have a draft for today.', `Another computer of yours started it. ${SAFE} Ask your agent to post it again, and it will show you both.`],
  helper_too_old: ['vibesquad needs an update.', `${SAFE} ${UPDATE}`],
  not_understood: ['That didn’t work.', `${SAFE} It may help to update vibesquad. ${UPDATE}`],
  no_draft: ['That draft isn’t here any more.', 'Ask your agent to write a new one.'],
  draft_gone: ['That draft is gone.', 'It was thrown away, or nobody changed it for seven days. Ask your agent to write a new one.'],
}

// For a link from setup, which only connects: the same reasons, without a draft.
const UPDATE_ONLY = `Run “${UPDATE_IT}” in a terminal.`
const passingSetup: Partial<Record<Word, Why>> = {
  offline: ['vibesquad can’t be reached.', 'Check your internet, then try again.'],
  try_later: ['That didn’t work.', 'Something went wrong on vibesquad’s side. Wait a minute, then try again.'],
  slow_down: ['That was a lot at once.', 'Wait a minute, then try again.'],
  busy: ['That didn’t work.', 'Wait a minute, then try again.'],
  too_many_computers: ['You have ten computers connected.', 'Disconnect one in Settings, then try again.'],
  wrong_day: ['The date on this computer looks wrong.', 'Set the clock, then try again.'],
}
const finalSetup: Partial<Record<Word, Why>> = {
  disconnected: ['This computer was disconnected.', ''],
  suspended: ['Your account is paused.', 'Write to support@vibesquad.lol.'],
  helper_too_old: ['vibesquad needs an update.', UPDATE_ONLY],
  not_understood: ['That didn’t work.', `It may help to update vibesquad. ${UPDATE_ONLY}`],
}

export const canPass = (word?: Word) => !!word && word in passing

export function failedPage(word: Word, tryAgain: string, agents: Agent[] = [], onlyConnects = false) {
  const button = `\n<p><a class="button" href="${escape(tryAgain)}">Try again</a></p>`
  if (onlyConnects) {
    const passes = passingSetup[word]
    if (passes) return pinkPage({ agents, headline: passes[0], text: passes[1], more: button })
    const [headline, text] = finalSetup[word] ?? ['That didn’t work.', '']
    return pinkPage({ agents, headline, text: `${text} To try again, run: ${show(places.launcher())} connect`.trim() })
  }
  const [headline, text] = passing[word] ?? final[word] ?? ['That didn’t work.', `${SAFE} ${AGAIN}`]
  return pinkPage({ headline, text, more: canPass(word) ? button : '', agents })
}
