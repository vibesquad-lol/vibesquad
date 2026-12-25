import { findPrivateThings } from '@vibesquad/core'
import type { Answer, Args } from './answers.ts'
import { checkText, type Draft, sameWords, saveDraft } from './drafts.ts'
import { writePrivate } from './files.ts'
import { holding } from './lock.ts'
import { log } from './log.ts'
import { places, Problem, show } from './places.ts'
import type { Project } from './projects.ts'
import { findSecret } from './secrets.ts'
import { isSame, parse, plain, readVoiceFile, shortId, withChanged, without, withSaid } from './voice-file.ts'
import { refusal } from './words.ts'

// How this maker wants their posts, for all their projects. Nothing here sends it anywhere. The limits are for what the
// helper adds: what the maker writes in the file themselves can be as long and as much as they like.

const SAID_MAX = 30
const CHANGED_MAX = 20
export const SAID_LENGTH = 200

/** Stops at a file that isn't text, so that nothing the maker has in it is written over. */
function read(): string | null {
  try {
    return readVoiceFile()
  } catch {
    throw new Problem(`${show(places.voice())} can’t be read as text, so nothing was saved in it. Ask the maker to put it right or delete it, then try again.`)
  }
}

const change = (work: (text: string | null) => string | null, patience?: number): Promise<void> => holding(places.voiceLock(), () => {
  const before = read()
  const after = work(before)
  if (after !== null && after !== before) writePrivate(places.voice(), after)
}, patience)

/** What an agent gets to read before it writes. Nothing when there is nothing to know yet, or the file is broken. */
export function voiceFor(project?: Pick<Project, 'id'>) {
  try {
    const { said, changed } = parse(read() ?? '')
    if (!said.length && !changed.length) return
    return {
      said: said.map(({ text }) => text),
      // What the maker took out can be a name that no other project should hear.
      posts: changed.map(({ words, was, project: from }) => ({ ...words, ...(was && project && from === shortId(project.id) && { changedFrom: was }) })),
      file: places.voice(),
    }
  } catch (error) {
    log('voice', (error as Error).message)
  }
}

/**
 * Learns from a draft whose words the maker changed by hand, once for the same words: what they take out of the file stays
 * out. A post that is as an agent wrote it says nothing about the maker. This never gets in the way of the draft itself.
 * Call it while holding the project's lock.
 */
export async function learnFrom(project: Project, draft: Draft): Promise<void> {
  const { site, makerChanged, learned: last, day } = draft
  const words = { headline: draft.headline, body: draft.body }
  const { headline = '', body = '' } = makerChanged?.before ?? {}
  // The link isn't how they sound.
  const was = site?.handEdited && makerChanged ? { headline, body } : undefined
  const isTheirs = was !== undefined && !sameWords(was, words) && words.headline.trim() !== ''
  if ((!isTheirs && !last) || (last && sameWords(last, words)) || findSecret(`${words.headline}\n${words.body}`)) return
  try {
    await change((given) => {
      // One for each draft: this takes the place of what it said before.
      const old = last && parse(given ?? '').changed.find((one) => isSame(one.words, last))
      let text = old ? without(given!, old) : given
      if (!isTheirs) return text
      const { changed } = parse(text ?? '')
      if (changed.length >= CHANGED_MAX) text = without(text!, changed[0])
      const isPrivate = [was.headline, was.body].some((one) => findPrivateThings(one).length > 0)
      return withChanged(text, { day, words, project, ...(!isPrivate && { was }) })
    }, 5000)
    draft.learned = words
    saveDraft(project, draft)
  } catch (error) {
    log('voice', (error as Error).message)
  }
}

export async function saveFeedback({ text: given = '', replaces }: Args): Promise<Answer> {
  checkText('feedback', given.trim(), SAID_LENGTH)
  const line = plain(given)
  if (!line) throw refusal('missing', {}, 'Feedback needs some words in it.')
  let said: string[] = []
  await change((text) => {
    const before = parse(text ?? '').said
    const old = replaces === undefined ? undefined : before.find((one) => one.text === plain(replaces))
    said = before.map((one) => one.text)
    if (replaces !== undefined && !old) {
      throw refusal('missing', { said }, 'There is no such line to replace. The lines there are now are under said. Give one of them exactly, or leave replaces out.')
    }
    const rest = before.filter((one) => one !== old)
    if (old?.text === line || rest.some((one) => one.text === line)) {
      const after = old && old.text !== line ? without(text!, old) : text
      said = parse(after ?? '').said.map((one) => one.text)
      return after
    }
    if (!old && rest.length >= SAID_MAX) throw refusal('voice_full', { said })
    const after = withSaid(old ? without(text!, old) : text, line)
    said = parse(after).said.map((one) => one.text)
    return after
  })
  return {
    ok: true, said, file: places.voice(),
    next: 'It’s saved on this computer, for all the maker’s projects. If another line under said contradicts it, call this again with that line as replaces. ' +
      'Tell the maker in a few words, and write the draft again if there is one.',
  }
}
