import { expect, test, vi } from 'vitest'

// The desk's pages, for a Connect link that brings a draft and for one from setup, which only connects.
// The page around the words comes from the built helper's folder, so here it is only the words.
vi.mock('../src/pages/page.ts', async (original) => {
  const real = await original<typeof import('../src/pages/page.ts')>()
  return {
    escape: real.escape,
    pinkPage: ({ headline, text = '', more = '' }: { headline: string; text?: string; more?: string }) => ({ html: `<h1>${headline}</h1><p>${text}</p>${more}`, policy: '' }),
  }
})

const { failedPage, workingPage } = await import('../src/pages/connected.ts')
const { newerLinkPage, oldLinkPage, openedBeforePage, twoBrowsersPage } = await import('../src/pages/old-link.ts')
const words = ({ html }: { html: string }) => html.replace(/<img[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const CONNECT = '~/.vibesquad/bin/vibesquad connect'

test('a link with a draft keeps its words', () => {
  expect(words(workingPage('claude_code'))).toBe('Getting your draft ready. This only takes a moment. Then you can look at it and post it.')
  expect(words(failedPage('unsure', '/again', 'claude_code'))).toBe('That didn’t work. Your draft is safe on this computer. Ask your agent to post it again.')
  expect(words(failedPage('offline', '/again', 'claude_code'))).toContain('Try again')
  expect(words(oldLinkPage('claude_code'))).toBe('This link is old. Ask your agent to post it again. Your draft is still safe on this computer.')
})

test('a link from setup only connects, and its pages never talk about a draft', () => {
  const used = `This link was already used or has run out. To connect, run: ${CONNECT}`
  const pages = [
    workingPage('claude_code', true), failedPage('unsure', '/again', undefined, true), oldLinkPage('claude_code', true),
    newerLinkPage('claude_code', true), twoBrowsersPage('claude_code', true), openedBeforePage('claude_code', true),
  ]
  expect(pages.map(words)).toEqual([
    'Connecting this computer to your vibesquad account…',
    `That didn’t work. To try again, run: ${CONNECT}`,
    used,
    `There is a newer link. To connect, run: ${CONNECT}`,
    used,
    used,
  ])
  for (const page of pages) expect(words(page)).not.toMatch(/draft|agent|post/i)
})

test('a failed link from setup keeps the reason, and Try again where a draft link has it', () => {
  const failures = ['offline', 'try_later', 'slow_down', 'busy', 'too_many_computers', 'wrong_day', 'disconnected', 'suspended', 'helper_too_old', 'not_understood', 'unsure'] as const
  for (const why of failures) {
    const [draft, setup] = [failedPage(why, '/again'), failedPage(why, '/again', undefined, true)].map(words)
    expect(words(failedPage(why, '/again', undefined, true)), why).not.toMatch(/draft|agent|post/i)
    // Try again where the draft link has it, and otherwise the command to run.
    const hasButton = draft.endsWith('Try again')
    expect(setup.endsWith('Try again'), why).toBe(hasButton)
    expect(setup.includes(`To try again, run: ${CONNECT}`), why).toBe(!hasButton)
  }
  expect(words(failedPage('offline', '/again', undefined, true))).toBe('vibesquad can’t be reached. Check your internet, then try again. Try again')
  expect(words(failedPage('too_many_computers', '/again', undefined, true))).toBe('You have ten computers connected. Disconnect one in Settings, then try again. Try again')
  expect(words(failedPage('suspended', '/again', undefined, true))).toBe(`Your account is paused. Write to support@vibesquad.lol. To try again, run: ${CONNECT}`)
  expect(words(failedPage('helper_too_old', '/again', undefined, true))).toBe(`vibesquad needs an update. Run “npx vibesquad.lol” in a terminal. To try again, run: ${CONNECT}`)
})
