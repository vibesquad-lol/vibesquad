import { GET_IT } from '../places.ts'
import type { Word } from '../words.ts'
import { escape, pinkPage } from './page.ts'

export const workingPage = () => pinkPage({
  headline: 'Getting your draft ready.', text: 'This only takes a moment. Then you can look at it and post it.', refresh: true,
})

const SAFE = 'Your draft is safe on this computer.'
const AGAIN = 'Ask your agent to post it again.'
const UPDATE = `Run “${GET_IT}” in a terminal and restart Claude Code. Then ask your agent to post it again.`
type Why = [headline: string, text: string]

/** These can pass, so their page has a button to try again. */
const passing: Partial<Record<Word, Why>> = {
  offline: ['VibeSquad can’t be reached.', `${SAFE} Check your internet, then try again.`],
  try_later: ['That didn’t work.', `Something went wrong on VibeSquad’s side. ${SAFE} Wait a minute, then try again.`],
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
  helper_too_old: ['VibeSquad needs an update.', `${SAFE} ${UPDATE}`],
  not_understood: ['That didn’t work.', `${SAFE} It may help to update VibeSquad. ${UPDATE}`],
  no_draft: ['That draft isn’t here any more.', 'Ask your agent to write a new one.'],
  draft_gone: ['That draft is gone.', 'It was thrown away, or nobody changed it for seven days. Ask your agent to write a new one.'],
}

export const canPass = (word?: Word) => !!word && word in passing

export function failedPage(word: Word, tryAgain: string) {
  const [headline, text] = passing[word] ?? final[word] ?? ['That didn’t work.', `${SAFE} ${AGAIN}`]
  const button = `\n<p><a class="button" href="${escape(tryAgain)}">Try again</a></p>`
  return pinkPage({ headline, text, more: canPass(word) ? button : '' })
}
