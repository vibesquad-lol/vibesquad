import { pinkPage } from './page.ts'

const AGAIN = 'Ask your agent to post it again, and you get a new link.'

export const oldLinkPage = () => pinkPage({
  headline: 'This link is old. Ask your agent to post it again.', text: 'Your draft is still safe on this computer.',
})

/** Asking for another one would drop the newer link, and that can be open already. */
export const newerLinkPage = () => pinkPage({
  headline: 'There is a newer link.', text: 'This one stopped working. Go on in the tab with the newer one, or ask your agent for its address.',
})

export const openedBeforePage = () => pinkPage({
  headline: 'You opened this link a while ago.', text: `Go on in the tab where you did. If it’s closed: ${AGAIN.replace('Ask', 'ask')}`,
})

export const twoBrowsersPage = () => pinkPage({
  headline: 'This link was opened in two browsers.', text: `To be safe, it stopped working in both. ${AGAIN}`,
})

export const otherBrowserPage = () => pinkPage({
  headline: 'This link was already opened in another browser.', text: 'It only works in that one, so go on there.',
})

export const connectedAlreadyPage = () => pinkPage({
  headline: 'This computer is already connected.', text: 'That was done in another browser, and this link can’t be used again. You can close this tab.',
})
