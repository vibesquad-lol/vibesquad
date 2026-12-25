import type { Answer } from './answers.ts'
import type { takeNotSent } from './drafts.ts'
import { show } from './places.ts'
import { commandOf, runTool, type Tool, tools } from './tools.ts'

const names = ({ takes }: Tool) => Object.keys(takes).map((key) => key.replace('*', ''))
const usage = (tool: Tool) =>
  `  vibesquad ${[commandOf(tool), ...Object.keys(tool.takes).map((key) => (key.endsWith('*') ? `--${key.slice(0, -1)} "..."` : `[--${key} "..."]`))].join(' ')}\n      ${tool.title}`
const JSON_FLAG = '  --json   Answer in JSON, for programs'
export const DRAFT_HELP = `Run these in the project's folder. They do the same as vibesquad’s tools in your agent.\n\n${tools.map(usage).join('\n')}\n\n${JSON_FLAG}`

const alone = tools.filter((tool) => commandOf(tool) === tool.command)
export const isToolCommand = (word?: string) => word === 'draft' || alone.some(({ command }) => command === word)

/** `vibesquad draft preview` and the others, with what comes after it. Returns what to exit with. */
export async function toolCommand(args: string[], print: (text: string) => void): Promise<number> {
  const isDraft = args[0] === 'draft'
  const [command, ...words] = isDraft ? args.slice(1) : args
  if (command === '--help' || command === '-h' || command === 'help') {
    print(DRAFT_HELP)
    return 0
  }
  const tool = tools.find((one) => one.command === command && one.isPrivate === isDraft)
  const read = tool && readArguments(tool, words)
  if (!read || !read.args) {
    const wrong = read ? read.wrong : command === undefined ? '' : alone.some((one) => one.command === command) ? `This one is "vibesquad ${command}", without "draft".`
      : `vibesquad doesn't know "draft ${command}".`
    if (words.includes('--json')) print(JSON.stringify({ ok: false, problem: 'missing', next: wrong }))
    else print(`${wrong && `${wrong}\n\n`}${DRAFT_HELP}`)
    return 2
  }
  if (read.help) {
    print(`Run this in the project's folder.\n\n${usage(tool)}\n\n${JSON_FLAG}`)
    return 0
  }
  const answer = await runTool(tool, read.args, process.cwd())
  print(read.json ? JSON.stringify(answer) : plainly(answer))
  return answer.ok ? 0 : 1
}

type Read = { args?: Record<string, string>; wrong: string; json: boolean; help?: boolean }
/** Takes `--headline "words"` and `--headline=words`. The word after a name is always its value, whatever it looks like. */
function readArguments(tool: Tool, words: string[]): Read {
  const args: Record<string, string> = {}
  let json = false
  const refuse = (wrong: string): Read => ({ wrong, json })
  for (let at = 0; at < words.length; at++) {
    const [, name, inline] = /^--([a-zA-Z]+)(?:=([^]*))?$/.exec(words[at]) ?? []
    if (words[at] === '--help' || words[at] === '-h') return { args, wrong: '', json, help: true }
    if (name === 'json' && inline === undefined) json = true
    else if (!name) return refuse(`vibesquad doesn't know what "${words[at]}" is for. Put words in quotes, after a name like --headline.`)
    else if (!names(tool).includes(name)) return refuse(`"${commandOf(tool)}" doesn't take --${name}.`)
    else if (name in args) return refuse(`Give --${name} only once.`)
    else {
      const value = inline ?? words[++at]
      if (value === undefined) return refuse(`There is nothing after --${name}.`)
      args[name] = value
    }
  }
  return { args, wrong: '', json }
}

type Plain = Record<'headline' | 'body' | 'link' | 'url' | 'version' | 'connectedTo', string> & {
  pictures: { mediaId: string; alt: string; video?: true }[]; ideas: string[]; notSent: ReturnType<typeof takeNotSent>; notes: { text: string }[]
  posted: { day: string; headline: string }[]; projects: { name: string; folder: string; lastWorkedOn?: string }[]; likely: string[]; voice: { said: string[]; file: string }
}
/** For a person at a terminal. */
export function plainly(answer: Answer): string {
  const { connectedTo, ideas, notSent, notes, posted, projects, likely, voice } = answer as Partial<Plain>
  const draft = (answer.draft ?? answer) as Partial<Plain>
  const list = (title: string, lines: string[] = []) => lines.length > 0 && [title, ...lines.map((line) => `  ${line}`)].join('\n')
  return [
    answer.next, connectedTo && `Connected to ${connectedTo}`, draft.headline, draft.body, draft.link && `Link: ${draft.link}`,
    list(draft.pictures?.some(({ video }) => video) ? 'Video:' : 'Pictures:', draft.pictures?.map(({ mediaId, alt }) => `${mediaId}  ${alt}`)), draft.url, draft.version && `Version ${draft.version}`,
    list('Other addresses:', ideas), list('Likely:', likely), list('Projects:', projects?.map(({ name, folder, lastWorkedOn = '' }) => `${lastWorkedOn}  ${name}  ${show(folder)}`)), notSent && ['Not sent:', notSent.headline, notSent.body, notSent.link, ...(notSent.pictures ?? []).map(({ file, alt }) => `  ${file}  ${alt}`)].filter(Boolean).join('\n'),
    voice && list(`How you want your posts, in ${show(voice.file)}:`, voice.said), list('Posted lately:', posted?.map(({ day, headline }) => `${day}  ${headline}`)), list('Notes:', notes?.map(({ text }) => text)),
  ].filter(Boolean).join('\n\n')
}
