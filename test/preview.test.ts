import { expect, test, vi } from 'vitest'
import type { Draft } from '../src/drafts.ts'
import type { Project } from '../src/projects.ts'

// The page's assets come from the built helper's folder. Here they are stand-ins, and the page is its main part only.
vi.mock('../src/pages/page.ts', async (original) => {
  const real = await original<typeof import('../src/pages/page.ts')>()
  return {
    escape: real.escape,
    loadAssets: () => ({ creatures: { crab: 'data:,', apple: 'data:,' } }),
    page: ({ main }: { main: string }) => ({ html: main, policy: '' }),
  }
})

const { previewPage } = await import('../src/pages/preview.ts')

const project: Project = { id: 'a-project', folders: [], name: 'Plant Parole' }
const draft = (words: Partial<Draft>): Draft => ({
  id: '5b0c2a4e-8d0f-4c5e-9a43-3f1d2b6c7e81', day: '2026-12-21', headline: '', body: '', pictures: [], removed: [], tried: [], ...words,
})
/** The words a person reads in the first element with this class, without tags. */
const textOf = (html: string, start: RegExp) => {
  const at = html.search(start)
  expect(at, String(start)).toBeGreaterThanOrEqual(0)
  const tag = /^<(\w+)/.exec(html.slice(at))![1]
  // Counts nested tags of the same name, so a div holding divs ends at its own closing tag.
  let depth = 0
  for (const match of html.slice(at).matchAll(new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g'))) {
    depth += match[1] ? -1 : 1
    if (!depth) return html.slice(at, at + match.index! + match[0].length).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  }
  throw new Error(`No end for ${start}`)
}

test('words without a title: the first sentence goes big on the board, and the rest reads below it, once', () => {
  const body = 'Shipped the water meter. ' + 'It texts you. '.repeat(12)
  const { html } = previewPage(project, draft({ body }))
  expect(html).toMatch(/<p class="words-board-text"[^>]*>Shipped the water meter\.<\/p>/)
  expect(html).not.toMatch(/<h2 class="words-board-text"/)
  const below = [...html.matchAll(/<p class="post-body"[^>]*>([^]*?)<\/p>/g)]
  expect(below).toHaveLength(1)
  expect(below[0][1]).toBe(body.slice('Shipped the water meter. '.length).trim())
  expect(html.split('Shipped the water meter.')).toHaveLength(2)
  // The crew stands on the board, as the last thing in it.
  expect(html).toMatch(/<div class="words-board[^"]*">[^]*<div class="crew">[^]*<\/div><\/div><\/div><\/div>\s*<\/div>/)
  expect(textOf(html, /<div class="words-board/)).toBe('Shipped the water meter.')
  expect(html).toContain('<img src="data:," alt="The crab (Claude Code)">')
  expect(html).not.toContain('class="floor"')
  // What follows the post is the page's, in the same quiet words as the version, so it doesn't read as the post's.
  expect(html).toContain('<p class="after">To change it, tell your agent.</p>')
})

test('a title goes big on the board as a heading, and the words read below it', () => {
  const { html } = previewPage(project, draft({ headline: 'Plants text you', body: 'Water them.' }))
  expect(html).toMatch(/<h2 class="words-board-text"[^>]*>Plants text you<\/h2>/)
  expect(html).toMatch(/<p class="post-body"[^>]*>Water them\.<\/p>/)
  expect(html).not.toMatch(/class="post-title"/)
})

test('short words go big on the board, with nothing below', () => {
  const { html } = previewPage(project, draft({ body: 'Plants text you now.' }))
  expect(html).toMatch(/<p class="words-board-text"[^>]*>Plants text you now\.<\/p>/)
  expect(html).not.toContain('class="post-body"')
})

test('the byline: you on line 1; the agent, the project and, once the site has it, who can see it on line 2', () => {
  const sent = previewPage(project, draft({
    headline: 'Plants text you', body: 'Water them.',
    site: { headline: 'Plants text you', body: 'Water them.', api: '', project: 'p', version: 1, audience: 'friends', posted: false, handEdited: false, ready: false },
  })).html
  expect(textOf(sent, /<div class="post-byline post-byline-who"/)).toBe('You')
  expect(textOf(sent, /<p class="post-byline post-byline-where"/)).toBe('with Claude Code · in Plant Parole · Friends Only')
  // Each "·" stays with the piece after it, and the project's piece can be cut to one line.
  expect(sent).toContain('<span class="post-byline-piece">with Claude Code</span> <span class="post-byline-piece post-byline-project">· in <b class="post-byline-name">')
  expect(sent).toContain('</span> <span class="post-byline-piece">· Friends Only</span>')
  expect(sent).not.toMatch(/the crab \(Claude Code\)\.|By <b>you<\/b>/)

  const here = previewPage({ ...project, name: 'Falls Up' }, draft({ headline: 'Falls up', agent: 'antigravity' })).html
  expect(textOf(here, /<p class="post-byline post-byline-where"/)).toBe('with Antigravity · in Falls Up')
  expect(here).toContain('alt="The apple (Antigravity)"')
})

test('under pictures, the title in bold and then the words; the crew stands on the picture', () => {
  const { html } = previewPage(project, draft({
    headline: 'Plants text you', body: 'Water them.',
    pictures: [{ id: 'a-picture', alt: 'A fern', width: 800, height: 600, up: true }],
  }))
  expect(html).toMatch(/<h2 class="post-title"[^>]*>Plants text you<\/h2>\s*<p class="post-body"[^>]*>Water them\.<\/p>/)
  expect(html).not.toContain('words-board')
  expect(html).toMatch(/<div class="picture-fallback">[^]*<div class="crew">[^]*<\/div><\/div><\/div><\/div>/)

  const untitled = previewPage(project, draft({ body: 'Water them.', pictures: [{ id: 'a-picture', alt: 'A fern', width: 800, height: 600, up: false }] })).html
  expect(untitled).not.toContain('class="post-title"')
})

test('a link stands along the bottom of the stage as on the site, goes nowhere, and is marked where it looks private', () => {
  const { html } = previewPage(project, draft({ headline: 'Plants text you', link: 'https://www.plantparole.com/try?as=sam@example.com&b' }))
  expect(textOf(html, /<div class="post-strip"/)).toBe('plantparole.com/try?as=sam@example.com&amp;bTry it')
  expect(html).toMatch(/<mark>[^<]*sam@example\.com(&amp;b)?<\/mark>/)
  expect(html).not.toContain('href="https://www.plantparole.com')
  expect(html).toMatch(/<\/div><div class="post-strip">[^]*Try it<\/span><\/div><\/div>/)
  for (const link of [undefined, 'javascript:alert(1)']) expect(previewPage(project, draft({ headline: 'Plants', link })).html).not.toContain('post-strip')
})
