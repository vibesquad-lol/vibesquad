import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type Agent, hasVisible, findPrivateThings, type PictureType, POST, type PrivateThing, tidyLink } from '@vibesquad/core'
import { connectingAgent } from './connect.ts'
import { readJson, writeJson, writePrivate } from './files.ts'
import { kindOf } from './folder.ts'
import { listFolder, apiAddress } from './places.ts'
import type { Prepared } from './picture.ts'
import { copyVideo, type VideoType } from './video.ts'
import { type Project, projectPath } from './projects.ts'
import { findSecret } from './secrets.ts'
import { refusal, type Word } from './words.ts'

/** What a draft says. `link` is the post's own, and isn't there when it has none. */
export type Words = { headline: string; body: string; link?: string }
export const wordsOf = ({ headline, body, link }: Omit<Words, 'link'> & { link?: string | null }): Words => ({ headline, body, ...(link && { link }) })

/** What the site never got of a draft that is the maker's now, or is gone. Without words when only pictures were missing. */
type NotSent = Partial<Words> & { pictures?: { file: string; alt: string }[] }

export type Picture = {
  id: string
  /** Its id on the site, when the site couldn't take it under the first one. */
  siteId?: string
  alt: string
  /** In the project's pictures folder. Not there for a picture that was added on another computer. */
  file?: string
  type?: PictureType | VideoType
  bytes?: number
  /** A video. A post has one at most, and nothing beside it. */
  video?: true
  seconds?: number
  /** True when the site waits for this video, and the desk sends it. */
  sending?: boolean
  /** The file with its full size, until it was sent. A picture is fine without it. */
  full?: string
  width: number
  height: number
  stage?: string
  bar?: string
  /** True when sending it was tried. */
  begun?: boolean
  /** True when the site has it. */
  up: boolean
}

export type Draft = Words & {
  /** The same id here and on the site. */
  id: string
  /** The date on this computer when it first went up, or when it was started. */
  day: string
  /** The agent that started it. Not there in a draft from before drafts named theirs. */
  agent?: Agent
  pictures: Picture[]
  /** Pictures the site may still have. */
  removed: string[]
  /** The site was older than links on drafts, so the maker has to add it. Only until that was said. */
  linkNotTaken?: boolean
  /** Why a video was taken out while nobody was there to hear it. Only until that was said. */
  videoProblem?: Word
  /** Words that were sent without hearing back. */
  tried: Words[]
  /** What the site said last. Not there for a draft that was never sent. */
  site?: Words & {
    api: string
    project: string
    version: number
    audience: 'friends' | 'friends_of_friends' | 'public'
    posted: boolean
    handEdited: boolean
    ready: boolean
  }
  makerChanged?: { before: Words; after: Words }
  /** The maker's words that voice.ts learned last. */
  learned?: Words
}

export function today(): string {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
}

/** A post of this project, as it was when it was last read. `day` is its draft's. */
type Posted = Words & { id: string; day: string }
const postedFile = (project: string) => projectPath(project, 'posted.json')
const POSTED_MAX = 10

function readPosted(project: string): Posted[] {
  const { posts } = readJson<{ posts: Posted[] }>(postedFile(project)) ?? {}
  return (Array.isArray(posts) ? posts : [])
    .filter((post) => [post?.id, post?.day, post?.headline, post?.body].every((text) => typeof text === 'string')).slice(-POSTED_MAX)
}

/** Keeps the words of the latest posts, so that no story is told twice. */
export function rememberPosted({ id: project }: Pick<Project, 'id'>, { id, day, headline, body }: Draft): void {
  const before = readPosted(project)
  const known = before.find((post) => post.id === id)
  if (known && sameWords(known, { headline, body })) return
  const now = { id, day, headline, body }
  writeJson(postedFile(project), { posts: (known ? before.map((post) => (post === known ? now : post)) : [...before, now]).slice(-POSTED_MAX) })
}

/** The newest first. */
export const postedLately = ({ id }: Pick<Project, 'id'>) => readPosted(id).reverse().map(({ day, headline, body }) => ({ day, headline, body }))

export const newDraft = (words: Words): Draft => ({
  id: randomUUID(), day: today(), agent: connectingAgent(), ...words, pictures: [], removed: [], tried: [],
})

// draft.json means "never sent". Once the site has a draft it is in sent.json, and stays there
// after it is posted, until the next one is sent.
const unsentFile = (project: string) => projectPath(project, 'draft.json')
const sentFile = (project: string) => projectPath(project, 'sent.json')

function readDraft(path: string): Draft | null {
  const draft = readJson<Draft>(path)
  return draft && typeof draft.id === 'string' && typeof draft.headline === 'string' && typeof draft.body === 'string' &&
    Array.isArray(draft.pictures) ? draft : null
}

/** The newest first. The second one is the last that was sent. */
export function drafts({ id }: Pick<Project, 'id'>): Draft[] {
  const sent = readDraft(sentFile(id))
  const mine = sent?.site?.api === apiAddress() ? sent : null
  const unsent = readDraft(unsentFile(id))
  // Both are there after a stop between the two steps of saving one that was just sent.
  return [unsent && unsent.id !== mine?.id ? unsent : null, mine].filter((draft) => draft !== null)
}

export const currentDraft = (project: Pick<Project, 'id'>): Draft | null => drafts(project)[0] ?? null

/** Null when the site has everything that is in the draft. */
function notSentOf(draft: Draft): NotSent | null {
  const { site, tried } = draft
  // Of words that were tried once, the only thing that could have arrived is those.
  const isKnown = site ? sameDraft(draft, site) : tried.length === 1 && sameDraft(draft, tried[0])
  const pictures = draft.pictures.filter((picture) => !picture.up && !picture.sending)
  return isKnown && !pictures.length ? null : notSentWith(isKnown ? undefined : draft, pictures)
}

/** Also keeps what the site never got of the draft before this one, when this one takes its place. */
export function saveDraft(project: Pick<Project, 'id'>, draft: Draft): void {
  const { id } = project
  const before = readDraft(sentFile(id))
  const lost = before?.site && before.id !== draft.id && notSentOf(before)
  if (lost) {
    keepNotSent(project, lost)
    if (!draft.site) writeJson(sentFile(id), { ...before, link: undefined, ...wordsOf(before.site!), pictures: before.pictures.filter(({ up }) => up), removed: [], tried: [] })
  }
  writeJson(draft.site ? sentFile(id) : unsentFile(id), draft)
  if (draft.site && readDraft(unsentFile(id))?.id === draft.id) deleteFile(project, { ...draft, site: undefined })
}

/** For a draft that is in another one now. */
export const deleteFile = ({ id }: Pick<Project, 'id'>, { site }: Pick<Draft, 'site'>) => rmSync(site ? sentFile(id) : unsentFile(id), { force: true })

/** For a draft that isn't on the site any more. What the site never got of it is kept. */
export function forgetDraft(project: Pick<Project, 'id'>, draft: Draft): void {
  const lost = notSentOf(draft)
  if (lost) keepNotSent(project, lost)
  deleteFile(project, draft)
  if (draft.pictures.some(({ id, siteId }) => (siteId ?? id) === readOutbox(project.id)?.media)) dropOutbox(project.id)
  tidyPictures(project)
}

/** A video's copy can be large, and once its draft is posted nobody needs it here. */
export function dropVideos(project: Pick<Project, 'id'>, draft: Draft): void {
  const over = draft.pictures.filter(({ video, up, file }) => video && up && file)
  if (!over.length) return
  for (const picture of over) picture.file = undefined
  saveDraft(project, draft)
  tidyPictures(project)
}

/** New words can still go into this one. */
export const isOpen = ({ site }: Draft) => !site || (!site.posted && !site.handEdited)

/** A new story doesn't go into this one any more. The maker can still be working on it, such as at five past midnight. */
export const isOfEarlierDay = ({ day }: Draft) => day < today()

/** Keeps a draft that was never sent, when a new one takes its place. saveDraft does it for one that was. */
export function setAside(project: Pick<Project, 'id'>, draft: Draft): void {
  if (!draft.site) keepNotSent(project, notSentWith(draft, draft.pictures))
}

/** True when everything in the draft is on the site. */
export const isAllSent = (draft: Draft) =>
  !!draft.site && sameDraft(draft, draft.site) && draft.pictures.every(({ up, sending }) => up || sending) && !draft.removed.length

/** True while the site waits for the draft's video. It has everything else then. */
export const isOnItsWay = ({ pictures }: Pick<Draft, 'pictures'>) => pictures.some(({ up, sending }) => !up && !!sending)

/** Changes exactly when what the maker would see changes. The order of pictures only changes when one comes or goes. */
export function fingerprint({ headline, body, link, pictures }: Words & Pick<Draft, 'pictures'>): string {
  const shown = pictures.map(({ id, alt }) => [id, alt]).sort(([a], [b]) => (a < b ? -1 : 1))
  return createHash('sha256').update(JSON.stringify([headline, body, shown, ...(link ? [link] : [])])).digest('hex').slice(0, 12)
}

export const sameWords = (a: Words, b: Words) => a.headline === b.headline && a.body === b.body
export const sameDraft = (a: Words, b: Words) => sameWords(a, b) && (a.link ?? '') === (b.link ?? '')

const notSentFile = (project: string) => projectPath(project, 'not-sent.json')
/** `given` has the pictures that an answer gave back. Their files stay for a week, so they can be used. */
type SavedNotSent = { words: NotSent[]; given: { file: string; at: number }[] }
const WEEK = 7 * 24 * 60 * 60_000

function readNotSent(project: string): SavedNotSent {
  const { words, given } = readJson<SavedNotSent>(notSentFile(project)) ?? {}
  return { words: Array.isArray(words) ? words : [], given: Array.isArray(given) ? given.filter(({ at }) => Date.now() - at < WEEK) : [] }
}
function writeNotSent(project: string, saved: SavedNotSent): void {
  if (saved.words.length || saved.given.length) writeJson(notSentFile(project), saved)
  else rmSync(notSentFile(project), { force: true })
}

export const notSentWith = (words: Words | undefined, pictures: Picture[]): NotSent => {
  const files = pictures.flatMap(({ file, full, alt }) => (file ? [{ file: full ?? file, alt }] : []))
  return { ...(words && wordsOf(words)), ...(files.length && { pictures: files }) }
}

/** Keeps what nobody else has, because the draft it was for is the maker's now or is gone. The next answer gives it back. */
export function keepNotSent({ id }: Pick<Project, 'id'>, lost: NotSent): void {
  const saved = readNotSent(id)
  const isNew = (lost.headline !== undefined || lost.pictures) && !saved.words.some((one) => JSON.stringify(one) === JSON.stringify(lost))
  if (isNew) writeNotSent(id, { ...saved, words: [...saved.words, lost] })
}

/** The oldest that was kept, with where the pictures are. It isn't kept after this. */
export function takeNotSent(project: Pick<Project, 'id'>): NotSent | undefined {
  const saved = readNotSent(project.id)
  if (!saved.words.length) return
  const draft = currentDraft(project)
  const [first, ...words] = saved.words.filter((one) => one.pictures || !draft || !sameDraft({ headline: '', body: '', ...one }, draft))
  const given = (first?.pictures ?? []).map(({ file }) => ({ file, at: Date.now() }))
  writeNotSent(project.id, { words, given: [...saved.given, ...given] })
  return first && { ...first, ...(first.pictures && { pictures: first.pictures.map(({ file, alt }) => ({ file: picturePath(project.id, file), alt })) }) }
}

/** True when uninstalling would take something with it that is only on this computer. */
export function hasUnsent(project: string): boolean {
  const sent = readDraft(sentFile(project))
  return kindOf(unsentFile(project)) === 'file' || !!readOutbox(project) || readNotSent(project).words.length > 0 || (!!sent?.site && !!notSentOf(sent))
}

const lengthOf = (text: string) => [...text].length

/** The words as the site will take them, or a refusal that says what to change. */
export function checkWords(given: Omit<Words, 'link'>): Omit<Words, 'link'> {
  const [headline, body] = [given.headline, given.body].map((text) => text.replace(/\r\n?/g, '\n').trim())
  checkText('headline', headline, POST.headlineMax)
  checkText('body', body, POST.bodyMax)
  if (!hasVisible(headline)) throw refusal('no_words')
  return { headline, body }
}

/** Nothing with a key in it leaves this computer, or is written down on it. */
export function checkText(field: string, text: string, max: number): void {
  // First, because looking for a key takes longer the more there is to look through.
  if (lengthOf(text) > max) throw refusal('too_long', {}, `The ${field} is ${lengthOf(text)} characters. It can be at most ${max}.`)
  const where = findSecret(text)
  if (where) {
    throw refusal('has_a_key', { where: { field, ...where } }, `The ${field} looks like it has a key, a token or a password in it: ` +
      `line ${where.line}, characters ${where.from} to ${where.to}. Nothing was sent or saved. Take that part out, then try again.`)
  }
  if (/\p{Surrogate}|\0/u.test(text)) throw refusal('missing', {}, `The ${field} has a character in it that isn't text. Take it out, then try again.`)
}

/** The post's link as the site will keep it, and '' for none. */
export function checkLink(given: string): string {
  checkText('link', given, 2000)
  const link = tidyLink(given)
  if (link === null || findPrivateThings(link).some(({ kind }) => kind === 'private address')) throw badLink()
  return link
}
export const badLink = () => refusal('bad_link', {}, 'That link doesn’t work for a post. Use the public web address where people can see or try what the post is about, or leave it out.')

export type Marked = PrivateThing & { field: string; mediaId?: string }
/** Private things that aren't keys. The maker sees them marked and decides. */
export const markedIn = (field: string, text: string): Marked[] => findPrivateThings(text).map((thing) => ({ field, ...thing }))
export const markedInDraft = ({ headline, body, link = '', pictures }: Words & Pick<Draft, 'pictures'>): Marked[] => [
  ...markedIn('headline', headline), ...markedIn('body', body), ...markedIn('link', link),
  ...pictures.flatMap(({ id, alt }) => markedIn('alt', alt).map((one) => ({ ...one, mediaId: id }))),
]

const endings: Record<PictureType | VideoType, string> = {
  'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
}

export const picturePath = (project: string, file: string) => projectPath(project, 'pictures', file)

/** Null when the folder or the file isn't ours to read. */
export function ownPicture(project: string, { file }: Pick<Picture, 'file'>): string | null {
  if (!file || kindOf(projectPath(project, 'pictures')) !== 'folder') return null
  const path = picturePath(project, file)
  return /^[0-9a-f-]{36}\.(webp|png|jpg|gif|mp4|mov|webm)$/.test(file) && kindOf(path) === 'file' ? path : null
}

function picturesFolder(project: string): string {
  const folder = projectPath(project, 'pictures')
  if (!['nothing', 'folder'].includes(kindOf(folder))) throw refusal('unsure')
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  chmodSync(folder, 0o700)
  return folder
}

export async function addVideo(project: Project, draft: Draft, path: string, alt: string): Promise<Picture> {
  const id = randomUUID()
  const folder = picturesFolder(project.id)
  const { type, bytes, seconds } = await copyVideo(path, join(folder, `${id}.part`))
  const file = `${id}.${endings[type]}`
  renameSync(join(folder, `${id}.part`), join(folder, file))
  // Its real shape comes from the site. Until then it's drawn as a wide one.
  const added: Picture = { id, alt, file, type, bytes, seconds, video: true, width: 16, height: 9, up: false }
  draft.pictures.push(added)
  return added
}

/** The one video that the desk has to send, with the link it goes to. The link is private: never in an answer or the log. */
export type Outbox = { media: string; file: string; link: string | null; api: string; at: number; tries: number }
const outboxFile = (project: string) => projectPath(project, 'sending.json')
export function readOutbox(project: string): Outbox | null {
  const saved = readJson<Outbox>(outboxFile(project))
  return saved && typeof saved.media === 'string' && typeof saved.file === 'string' && (saved.link === null || typeof saved.link === 'string') ? saved : null
}
export const writeOutbox = (project: string, video: Outbox) => writeJson(outboxFile(project), video)
export const dropOutbox = (project: string) => rmSync(outboxFile(project), { force: true })

export function addPicture(project: Project, draft: Draft, { bytes, full, animated: _animated, ...picture }: Prepared, alt: string): Picture {
  const id = randomUUID()
  const folder = picturesFolder(project.id)
  const added: Picture = { id, alt, file: `${id}.${endings[picture.type]}`, bytes: bytes.length, ...(full && { full: `${randomUUID()}.webp` }), ...picture, up: false }
  writePrivate(join(folder, added.file!), bytes)
  if (full) writePrivate(join(folder, added.full!), full)
  draft.pictures.push(added)
  return added
}

/** Deletes the picture files that no draft here uses any more. */
export function tidyPictures({ id }: Pick<Project, 'id'>): void {
  const folder = projectPath(id, 'pictures')
  if (kindOf(folder) !== 'folder') return
  const { words, given } = readNotSent(id)
  const used = [...drafts({ id }), ...words, { pictures: given }, { pictures: [readOutbox(id) ?? {}] }].flatMap(({ pictures = [] }) => pictures.flatMap((one: { file?: string; full?: string }) => [one.file, one.full]))
  for (const name of listFolder(folder)) if (!used.includes(name)) rmSync(join(folder, name), { recursive: true, force: true })
}

/** Turns it into a draft that the site doesn't know, with the same words and pictures. */
export function startOver(project: Pick<Project, 'id'>, draft: Draft): void {
  if (!draft.site) return
  const before = { ...draft }
  // Pictures that are only on the site stay there, with the draft before this one.
  const pictures = draft.pictures.filter((picture) => ownPicture(project.id, picture))
    .map((picture) => ({ ...picture, siteId: randomUUID(), begun: false, sending: undefined, up: false }))
  Object.assign(draft, newDraft(wordsOf(draft)), { pictures, site: undefined, makerChanged: undefined })
  writeJson(unsentFile(project.id), draft)
  deleteFile(project, before)
}
