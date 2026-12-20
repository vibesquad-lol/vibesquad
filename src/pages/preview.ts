import { AUDIENCES, findPrivateThings, postColors, wordsCard } from '@vibesquad/core'
import { boardSize, stageSize } from '../../site/src/stage/layout.ts'
import { theme } from '../../site/src/theme.ts'
import { type Draft, fingerprint, isAllSent, markedInDraft, ownPicture, type Picture } from '../drafts.ts'
import type { Project } from '../projects.ts'
import { draftPage, postPage } from '../site.ts'
import { escape, loadAssets, page, type Page } from './page.ts'

// The post as its card on the site draws it, in plain HTML. The classes are the site's own, from stage.css.

const alignment = { left: 'start', center: 'center', right: 'end' }

/** Escapes the text, and marks what looks private in it. */
function words(text: string): string {
  let html = ''
  let at = 0
  for (const { start, end } of findPrivateThings(text).sort((a, b) => a.start - b.start)) {
    if (start < at) continue
    html += `${escape(text.slice(at, start))}<mark>${escape(text.slice(start, end))}</mark>`
    at = end
  }
  return html + escape(text.slice(at))
}

const isColor = (color?: string): color is string => /^#[0-9a-f]{6}$/i.test(color ?? '')
const round = (value: number) => Math.round(value * 100) / 100

export function previewPage(project: Project, draft: Draft): Page {
  const { headline, body, pictures, site } = draft
  const { crab } = loadAssets()
  const card = pictures.length ? null : wordsCard(draft.id, headline)
  const stage = pictures.length ? (isColor(pictures[0].stage) ? pictures[0].stage : postColors[0].stage) : card!.colors.stage
  const bar = pictures.length ? (isColor(pictures[0].bar) ? pictures[0].bar : theme.color.pink) : card!.colors.bar
  const style: string[] = []

  /** A stage in a color of its own, with something on it. */
  const onStage = (name: string, color: string, inside: string, crew: string) => {
    const floor = theme.stage.floor[color] ?? `color-mix(in srgb, ${color} 83%, ${theme.color.ink})`
    style.push(`.${name}{background:${color}}.${name} .floor{background:${floor}}`)
    return `<div data-post-stage class="${name}">${inside}${crew && `${crew}<div class="floor"></div>`}</div>`
  }
  const pictureOn = (picture: Picture, index: number) => {
    const { width, height } = boardSize({ w: Math.max(1, picture.width), h: Math.max(1, picture.height) }, stageSize)
    style.push(`.b${index}{width:${round(width / stageSize.w * 100)}%;aspect-ratio:${round(width)}/${round(height)}}`)
    const board = ownPicture(project.id, picture)
      ? `<div class="picture-board b${index}"><img src="${picture.id}" alt="${escape(picture.alt)}"></div>`
      : `<div class="picture-fallback"><p dir="auto">${words(picture.alt)}</p></div>`
    const position = pictures.length > 1 ? `<div class="position">${index + 1} of ${pictures.length}</div>` : ''
    return `<div data-board-slot="${pictures.length > 1 ? 'carousel' : 'single'}">${board}${position}</div>`
  }
  const wordsOn = () => {
    const { layout, colors, size, lines } = card!
    const background = { left: theme.color.white, center: colors.bar, right: theme.color.ink }[layout]
    const ink = { left: theme.color.ink, center: theme.color.white, right: colors.stage }[layout]
    const fits = fitted(lines, size)
    style.push(`.words-board{background:${background}}.words-board-text{font-size:clamp(16px,${round(fits / 6.6)}cqw,${fits}px);text-align:${alignment[layout]};color:${ink}}`)
    return `<div data-board-slot="single"><div class="words-board${lines.length <= 5 ? ' words-board-tilt' : ''}"><h2 class="words-board-text" dir="auto">${words(headline)}</h2></div></div>`
  }

  const crew = `<div class="crew"><div class="crew-member"><img src="${crab}" alt="The crab (Claude Code)"></div></div>`
  const described = ({ alt }: Picture, index: number) =>
    `${pictures.length > 1 ? `Picture ${index + 1}` : 'The picture'}, for people who can’t see it: <bdi>${words(alt)}</bdi>`
  const others = pictures.slice(1).map((picture, index) => `<figure class="picture alone">
${onStage(`s${index + 1}`, isColor(picture.stage) ? picture.stage : stage, pictureOn(picture, index + 1), '')}
<figcaption>${described(picture, index + 1)}</figcaption>
</figure>`)

  const main = `<div class="draft">
<h1>${site?.posted ? 'Your post' : 'Your draft'}</h1>
<p class="lead">${where(draft)}</p>
${!site?.posted && markedInDraft(draft).length ? '<p class="note">The <mark>marked</mark> parts look private. If they don’t belong in a post, ask your agent to take them out.</p>\n' : ''}<article class="post-card" aria-label="Post preview">
${onStage('s0', stage, card ? wordsOn() : pictureOn(pictures[0], 0), crew)}
${pictures.length ? `<h2 class="post-title" dir="auto">${words(headline)}</h2>\n` : ''}${body ? `<p class="post-body" dir="auto">${words(body)}</p>\n` : ''}<p class="post-byline"><b><bdi>${escape(project.name)}</bdi></b>. By <b>you</b> and the crab (Claude Code).${site ? ` ${AUDIENCES[site.audience]}.` : ''}</p>
</article>
${pictures.length ? `<p>${described(pictures[0], 0)}</p>\n` : ''}${others.length ? `<h2 class="small">${others.length === 1 ? 'The other picture' : 'The other pictures'}</h2>\n${others.join('\n')}\n` : ''}${site?.posted ? '' : '<p>To change it or to post it, tell your agent.</p>\n'}
<p class="version">Version ${fingerprint(draft)}</p>
</div>`
  return page({ title: 'Your draft', main, color: bar, style: style.join('\n') })
}

function where(draft: Draft): string {
  const link = (address: string, text: string) => `<a href="${escape(address)}">${text}</a>`
  if (draft.site?.posted) return `You posted it. ${link(postPage(draft), 'See the post')}.`
  if (isAllSent(draft)) return `It’s on your account, and nobody else sees it until you post it there. ${link(draftPage(draft), 'Go to it')}.`
  if (draft.site) return 'What you see here is on this computer only. Your account has an older version. Nobody else sees either until you post it.'
  return 'It’s on this computer only. Nobody else sees it until you post it.'
}

/**
 * The size at which the words fit their board. The site measures them in the browser, and a page without scripts can't, so
 * this goes by how wide letters are on average.
 */
function fitted(lines: string[], size: number): number {
  const [boardWidth, boardHeight] = [520, 198]
  // A little more than each takes in this font.
  const widths: [RegExp, number][] = [
    [/[\p{M}\u200b-\u200f\ufe0f]/u, 0], [/[ilj.,:;'’!|]/, 0.33], [/W/, 1.06], [/[mwM@%—]/, 0.96], [/[A-Z0-9]/, 0.72], [/[ -~]/, 0.59],
    [/[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u, 0.75],
  ]
  const widthOf = (text: string) => [...text].reduce((width, letter) => width + (widths.find(([letters]) => letters.test(letter))?.[1] ?? 1.1), 0)
  const rows = (size: number) => lines.reduce((count, line) => {
    let [rows, used] = [1, 0]
    for (const word of line.split(/\s+/)) {
      const width = widthOf(word) * size
      if (used && used + width > boardWidth) [rows, used] = [rows + 1, 0]
      rows += Math.ceil(width / boardWidth) - 1
      used += width % boardWidth + 0.27 * size
    }
    return count + rows
  }, 0)
  while (size > 16 && rows(size) * size * 1.04 > boardHeight) size--
  return size
}
