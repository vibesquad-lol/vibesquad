import { type Agent, agentOf } from '@vibesquad/core'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { here } from '../places.ts'
import { theme } from '../../site/src/theme.ts'

// What the pages have in common. A page has no scripts and loads nothing from anywhere else, and the policy it is sent
// with holds it to that.

export type Page = { html: string; policy: string }

const read = (name: string) => readFileSync(join(here(), 'assets', name))
const inline = (name: string, type: string) => `data:${type};base64,${read(name).toString('base64')}`

const load = () => ({
  style: `${read('stage.css').toString('utf8')}\n${common({ medium: inline('medium.ttf', 'font/ttf'), bold: inline('bold.ttf', 'font/ttf'), heavy: inline('heavy.ttf', 'font/ttf') })}`,
  mark: read('mark.svg').toString('utf8').replace('<svg ', '<svg width="44" height="44" ').replace(/ role="img" aria-label="[^"]*"/, ' aria-hidden="true"'),
  icon: inline('icon.svg', 'image/svg+xml'),
  /** Each agent's creature, as CREATURES names it. */
  creatures: { crab: inline('crab.webp', 'image/webp'), apple: inline('apple.webp', 'image/webp') },
})
let assets: ReturnType<typeof load> | undefined
/** All at once at the start: an update or an uninstall can take the folder away while the desk runs. */
export const loadAssets = () => (assets ??= load())

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escape = (text: string) => text.replace(/[&<>"']/g, (character) => entities[character])

/** `title` and `main` are HTML. `color` is for the bar, and for the whole page when `isPink`. */
export function page({ title, main, style = '', color = theme.color.pink, isPink = false, refresh = false }: {
  title: string; main: string; style?: string; color?: string; isPink?: boolean; refresh?: boolean
}): Page {
  const { style: shared, mark, icon } = loadAssets()
  const css = `${shared}\n.bar{background:${color}}\n${style}`
  const hash = createHash('sha256').update(css).digest('base64')
  return {
    html: `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<link rel="icon" href="${icon}">
${refresh ? '<meta http-equiv="refresh" content="1">\n' : ''}<title>${title} · vibesquad</title>
<style>${css}</style>
</head>
<body${isPink ? ' class="pink"' : ''}>
<header class="bar"><div class="bar-row">${mark}<span class="name">vibesquad</span></div></header>
<main>${main}</main>
</body>
</html>
`,
    policy: `default-src 'none'; style-src 'sha256-${hash}'; img-src 'self' data:; media-src 'self'; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  }
}

/** White on pink, with the creatures of the maker's agents when they are known, for a page that only has something to say. */
export const pinkPage = ({ headline, text, more = '', refresh, agents }: {
  headline: string; text?: string; more?: string; refresh?: boolean; agents: Agent[]
}) => {
  const creatures = agents.map(agentOf).map(({ creature, name }) => `<img class="creature" alt="The ${creature} (${name})" src="${loadAssets().creatures[creature]}">`)
  return page({
    title: escape(headline), isPink: true, refresh,
    main: `<h1>${escape(headline)}</h1>${text ? `\n<p class="lead">${escape(text)}</p>` : ''}${more}${creatures.length ? `\n<div class="creatures">${creatures.join('')}</div>` : ''}`,
  })
}

const common = (fonts: { medium: string; bold: string; heavy: string }) => {
  const { color, font, stage, tap } = theme
  const faces = (['medium', 'bold', 'heavy'] as const).map((weight) => `@font-face{font-family:${font[weight]};src:url(${fonts[weight]})}`)
  return `${faces.join('\n')}
body{margin:0;min-height:100vh;background:${color.white};color:${color.plum};font:17px/1.45 ${font.medium},sans-serif;overflow-wrap:anywhere}
b{font-family:${font.bold};font-weight:normal}
.bar-row{box-sizing:border-box;max-width:1080px;min-height:72px;margin:0 auto;padding:0 24px;display:flex;align-items:center;gap:10px}
.name{font:30px/34px ${font.heavy};letter-spacing:-.45px;color:${color.white}}
main{box-sizing:border-box;max-width:1080px;margin:0 auto;padding:16px}
h1{margin:0;font:42px/45px ${font.heavy};letter-spacing:-.6px;text-wrap:balance}
.lead{max-width:640px;margin:12px 0 0;font-size:20px}
.lead a{display:inline-block;padding:8px 0;font-family:${font.bold};color:inherit}
.pink{background:${color.pink};color:${color.white}}
.pink h1{max-width:800px}
.creatures{display:flex;align-items:flex-end;gap:16px;margin-top:36px}
.creature{display:block;height:190px;min-width:0;object-fit:contain}
.button{display:inline-flex;align-items:center;min-height:${tap.min + 4}px;margin-top:24px;padding:0 20px;border-radius:10px;background:${color.yellow};color:${color.plum};font:18px ${font.bold};text-decoration:none}
.button:hover,.button:focus-visible{text-decoration:underline}
.button:focus-visible{outline:3px solid ${color.white};outline-offset:3px}
.draft{max-width:660px;margin:0 auto}
.draft .lead{margin-bottom:24px}
.post-card{margin-bottom:40px}
.post-title{font-family:${font.heavy}}
.post-byline{color:${stage.byline}}
.post-byline b{color:${color.plum}}
.post-byline-block{grid-template-columns:minmax(0,1fr)}
[data-post-stage],[data-board-slot]{position:relative;display:flex;flex-direction:column}
.picture-board img{outline-color:${color.ink}}
.crew{pointer-events:none}
.picture-board video{display:block;width:100%;height:100%;object-fit:contain;background:${color.ink}}
.picture-fallback{background:${color.white};color:${color.ink}}
.position{position:absolute;top:8px;z-index:2;padding:8px 12px;border-radius:10px;background:${color.white};color:${color.ink};font:16px/1.4 ${font.bold}}
.words-board{border-color:${color.ink}}
.words-board-text{font-family:${font.heavy}}
.post-strip{color:${color.ink}}
.post-strip-try{background:${color.white};font-family:${font.bold}}
.alone [data-board-slot]{min-height:0;padding-bottom:5cqw}
.picture{margin:0 0 24px}
.picture-fallback .missing{color:${stage.byline};font-size:16px}
.described{margin:40px 0 32px;padding:14px 16px 2px;border-radius:10px;background:${theme.wash};color:${stage.byline};font-size:16px}
.described h2{margin:0;font:16px/1.4 ${font.bold}}
.described p{margin:2px 0 12px}
.described .said{color:${color.plum}}
.described .hint{margin-top:4px}
mark{border-radius:4px;background:${color.yellow};color:${color.ink};box-shadow:0 0 0 2px ${color.yellow}}
.note{margin:0 0 24px;padding:14px 16px;border:2px solid ${color.plum};border-radius:10px}
.after,.version{color:${stage.byline};font-size:16px}
h2.small{margin:32px 0 12px;font:16px/1.4 ${font.bold};color:${stage.byline}}`
}
