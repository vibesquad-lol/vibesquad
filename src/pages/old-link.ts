import type { Agent } from '@vibesquad/core'
import { places, show } from '../places.ts'
import { pinkPage } from './page.ts'

const AGAIN = 'Ask your agent to post it again, and you get a new link.'

/** How to connect, for a link from setup that can't be used. */
const toConnect = () => `To connect, run: ${show(places.launcher())} connect`
/** For a link from setup, which only connects, in place of the pages that talk about the agent and a draft. */
const usedPage = (agents: Agent[]) => pinkPage({ agents, headline: 'This link was already used or has run out.', text: toConnect() })

/** `onlyConnects`: the link came from setup, with no project and no draft. */
export const oldLinkPage = (agents: Agent[], onlyConnects = false) => (onlyConnects ? usedPage(agents) : pinkPage({ agents,
  headline: 'This link is old. Ask your agent to post it again.', text: 'Your draft is still safe on this computer.',
}))

/** Asking for another one would drop the newer link, and that can be open already. */
export const newerLinkPage = (agents: Agent[], onlyConnects = false) => pinkPage({ agents,
  headline: 'There is a newer link.',
  text: onlyConnects ? toConnect() : 'This one stopped working. Go on in the tab with the newer one, or ask your agent for its address.',
})

export const openedBeforePage = (agents: Agent[], onlyConnects = false) => (onlyConnects ? usedPage(agents) : pinkPage({ agents,
  headline: 'You opened this link a while ago.', text: `Go on in the tab where you did. If it’s closed: ${AGAIN.replace('Ask', 'ask')}`,
}))

export const twoBrowsersPage = (agents: Agent[], onlyConnects = false) => (onlyConnects ? usedPage(agents) : pinkPage({ agents,
  headline: 'This link was opened in two browsers.', text: `To be safe, it stopped working in both. ${AGAIN}`,
}))

export const otherBrowserPage = (agents: Agent[]) => pinkPage({ agents,
  headline: 'This link was already opened in another browser.', text: 'It only works in that one, so go on there.',
})

export const connectedAlreadyPage = (agents: Agent[]) => pinkPage({ agents,
  headline: 'This computer is already connected.', text: 'That was done in another browser, and this link can’t be used again. You can close this tab.',
})
