import { agentOf, AUDIENCES, findPrivateThings, postBoard, postColors, wordsCard } from '@vibesquad/core'
import { linkName } from '../../site/src/stage/post-link.ts'
import { boardSize, stageSize } from '../../site/src/stage/layout.ts'
import { theme } from '../../site/src/theme.ts'
import { type Draft, fingerprint, isAllSent, isOnItsWay, markedInDraft, ownPicture, type Picture } from '../drafts.ts'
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

/**
 * How wide the crew stands, in cqw of the stage: it's 16cqw tall (stage.css), and the widest creature is 1.08 times its
 * height. Beside a picture narrow enough to leave this much room, it stands on the tint.
 */
const crewWidth = 18

export function previewPage(project: Project, draft: Draft): Page {
  const { headline, body, link, pictures, site } = draft
  const agent = agentOf(draft.agent)
  const { creatures } = loadAssets()
  // What goes big on the board, and what reads below it, as the site's card has it.
  const board = postBoard({ headline, body, pictures: pictures.length })
  const card = board.kind === 'words' ? wordsCard(draft.id, board.big) : null
  const stage = card ? card.colors.stage : isColor(pictures[0].stage) ? pictures[0].stage : postColors[0].stage
  const bar = card ? card.colors.bar : isColor(pictures[0].bar) ? pictures[0].bar : theme.color.pink
  const style: string[] = []

  // The agent's creature stands small on the board's bottom-right corner. This computer doesn't know the maker's
  // character, so it stands alone.
  const crew = `<div class="crew"><div class="crew-member"><img src="${creatures[agent.creature]}" alt="The ${agent.creature} (${agent.name})"></div></div>`

  /** A stage in a color of its own, with something on it. */
  const onStage = (name: string, color: string, inside: string, strip = '') => {
    style.push(`.${name}{background:${color}}`)
    return `<div data-post-stage class="${name}">${inside}${strip}</div>`
  }
  const pictureOn = (picture: Picture, index: number, corner: string) => {
    const { width, height } = boardSize({ w: Math.max(1, picture.width), h: Math.max(1, picture.height) }, stageSize)
    const wide = width / stageSize.w * 100
    style.push(`.b${index}{width:${round(wide)}%;aspect-ratio:${round(width)}/${round(height)}}`)
    const beside = corner && (100 - Math.min(wide, 88)) / 2 >= crewWidth + 3 ? ' picture-board-beside' : ''
    const shown = ownPicture(project.id, picture)
      ? `<div class="picture-board${beside} b${index}">${picture.video
        ? // Without a time, Safari shows nothing until it plays.
        `<video src="${picture.id}#t=0.1" aria-label="${escape(picture.alt)}" controls muted playsinline preload="metadata"></video>` : `<img src="${picture.id}" alt="${escape(picture.alt)}">`}${corner}</div>`
      // A picture the site already has stays in the post. One that never went up is taken out of the draft when it's sent.
      : `<div class="picture-fallback"><p class="missing">The ${picture.video ? 'video' : 'picture'} isn’t on this computer. ${picture.up ? 'It’s still in the post.' : 'It won’t be in the post.'}</p>${corner}</div>`
    const position = pictures.length > 1 ? `<div class="position">${index + 1} of ${pictures.length}</div>` : ''
    const kind = corner ? ' data-board-kind="pictures"' : ''
    return `<div data-board-slot="${pictures.length > 1 ? 'carousel' : 'single'}"${kind}>${shown}${position}</div>`
  }
  const wordsOn = (big: string, heading: boolean) => {
    const { layout, colors, size, lines } = card!
    const background = { left: theme.color.white, center: colors.bar, right: theme.color.ink }[layout]
    const ink = { left: theme.color.ink, center: theme.color.white, right: colors.stage }[layout]
    const fits = fitted(lines, size)
    style.push(`.words-board{background:${background}}.words-board-text{font-size:clamp(16px,${round(fits / 6.6)}cqw,${fits}px);text-align:${alignment[layout]};color:${ink}}`)
    const tag = heading ? 'h2' : 'p'
    return `<div data-board-slot="single" data-board-kind="words"><div class="words-board${heading && lines.length <= 5 ? ' words-board-tilt' : ''}"><${tag} class="words-board-text" dir="auto">${words(big)}</${tag}>${crew}</div></div>`
  }

  // The post's link along the bottom of the stage, as LinkStrip draws it in a draft's preview: it goes nowhere.
  const linked = linkName(link)
  if (linked) {
    const floor = theme.stage.floor[stage] ?? `color-mix(in srgb,${stage} 83%,${theme.color.ink})`
    const ink = theme.stage.ink[stage] ?? theme.color.plum
    style.push(`.post-strip{background:${floor}}.post-strip-try{color:${ink};border-color:color-mix(in srgb,${ink} 45%,transparent)}`)
  }
  const strip = linked ? `<div class="post-strip"><span class="post-strip-address" dir="ltr"><b><bdi dir="ltr">${words(linked.name)}</bdi></b>${linked.rest && `<span><bdi dir="ltr">${words(linked.rest)}</bdi></span>`}</span><span class="post-strip-try">Try it</span></div>` : ''

  // Line 1 is you; a draft has no time yet. Line 2 wraps only between its pieces, each "·" with the piece after it.
  const pieces = [
    `with ${agent.name}`,
    `· in <b class="post-byline-name"><span class="post-byline-cut"><bdi>${escape(project.name)}</bdi></span></b>`,
    ...site ? [`· ${AUDIENCES[site.audience]}`] : [],
  ].map((words, index) => `<span class="${index === 1 ? 'post-byline-piece post-byline-project' : 'post-byline-piece'}">${words}</span>`)
  const byline = `<div class="post-byline-block">
<div class="post-byline post-byline-who"><p class="post-byline-line"><b class="post-byline-name"><span class="post-byline-cut">You</span></b></p></div>
<p class="post-byline post-byline-where">${pieces.join(' ')}</p>
</div>`
  // What the board doesn't show reads below it, once: under pictures the title in bold, then the words.
  const title = board.kind === 'pictures' && board.title ? `<h2 class="post-title" dir="auto">${words(board.title)}</h2>\n` : ''
  const below = board.below ? `<p class="post-body" dir="auto">${words(board.below)}</p>\n` : ''
  // Each picture's description, in one quiet box after the whole post, so the post comes first and the box marks its end.
  const what = pictures[0]?.video ? 'Video' : 'Picture'
  const described = pictures.length ? `<section class="described">
${pictures.map(({ alt }, index) => `<h2>${pictures.length > 1 ? `Picture ${index + 1} description` : `${what} description`}</h2>
<p class="said" dir="auto">${words(alt)}</p>`).join('\n')}
<p class="hint">It’s what people who can’t see the ${pictures.length > 1 ? 'pictures' : what.toLowerCase()} hear.</p>
</section>
` : ''
  const others = pictures.slice(1).map((picture, index) => `<figure class="picture alone">
${onStage(`s${index + 1}`, isColor(picture.stage) ? picture.stage : stage, pictureOn(picture, index + 1, ''))}
</figure>`)

  const main = `<div class="draft">
<h1>${site?.posted ? 'Your post' : 'Your draft'}</h1>
<p class="lead">${where(draft)}</p>
${!site?.posted && markedInDraft(draft).length ? '<p class="note">The <mark>marked</mark> parts look private. If they don’t belong in a post, ask your agent to take them out.</p>\n' : ''}<article class="post-card" aria-label="Post preview">
${byline}
${onStage('s0', stage, board.kind === 'words' ? wordsOn(board.big, board.heading) : pictureOn(pictures[0], 0, crew), strip)}
${title}${below}</article>
${others.length ? `<h2 class="small">${others.length === 1 ? 'The other picture' : 'The other pictures'}</h2>\n${others.join('\n')}\n` : ''}${described}${site?.posted ? '' : '<p class="after">To change it, tell your agent.</p>\n'}
<p class="version">Version ${fingerprint(draft)}</p>
</div>`
  return page({ title: 'Your draft', main, color: bar, style: style.join('\n') })
}

function where(draft: Draft): string {
  const link = (address: string, text: string) => `<a href="${escape(address)}">${text}</a>`
  if (draft.site?.posted) return `You posted it. ${link(postPage(draft), 'See the post')}.`
  if (isAllSent(draft) && isOnItsWay(draft)) return `It’s on your account, and the video is still on its way there. Nobody else sees it until you post it. ${link(draftPage(draft), 'Go to it')}.`
  if (isAllSent(draft)) return `It’s on your account, and nobody else sees it until you post it there. ${link(draftPage(draft), 'Go to it')}.`
  if (draft.site) return 'What you see here is on this computer only. Your account has an older version. Nobody else sees either until you post it.'
  return 'It’s on this computer only. Nobody else sees it until you post it.'
}

/**
 * The size at which the words fit their board. The site measures them in the browser, and a page without scripts can't, so
 * this goes by how wide letters are on average.
 */
function fitted(lines: string[], size: number): number {
  // Inside the board's padding (stage.css) on the widest stage, 660px: the bottom padding keeps the words clear of the crew.
  const [boardWidth, boardHeight] = [520, 160]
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
