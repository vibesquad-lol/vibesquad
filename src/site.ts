import { randomUUID } from 'node:crypto'
import {
  computerRoutes, type DraftReply, type FinishFullReply, isProjectSlug, type MediaReply, type MeReply, plainWords, POST, type ProjectReply, type ReadyReply, type SaveDraftReply,
  type StartMediaReply, toSlug,
} from '@vibesquad/core'
import { readFileSync } from 'node:fs'
import { type AskOptions, askSite, isConnected, upload } from './api.ts'
import { connectingAgent } from './connect.ts'
import { ensureDesk, tellDesk } from './desk.ts'
import { deleteFile, dropOutbox, dropVideos, readOutbox, writeOutbox, type Draft, fingerprint, isOnItsWay, keepNotSent, notSentWith, ownPicture, type Picture, rememberPosted, sameDraft, saveDraft, startOver, today, wordsOf, badLink } from './drafts.ts'
import { apiAddress, siteAddress } from './places.ts'
import { allProjects, noteMode, onSite, type Project, projectPath, readProject, saveProject } from './projects.ts'
import { holding } from './lock.ts'
import { learnFrom } from './voice.ts'
import { refusal, Refusal, type Word, wordOf } from './words.ts'

// Makes the site's draft the same as the one on this computer. Call these while holding the project's lock: every step is
// saved as it is done, so after a stop or a lost reply the next call goes on from there, with the same ids.

/** The page says when the draft isn't the one of this link any more. A video that comes in is no such change. */
export const draftPage = (draft: Draft) => `${siteAddress()}/drafts/${draft.id}?v=${draft.site!.version}${isOnItsWay(draft) ? '&video=1' : ''}`
export const postPage = ({ id }: Draft) => `${siteAddress()}/posts/${id}`
export const projectPage = (slug: string) => `${siteAddress()}/projects/${slug}`

/** What went wrong can pass, by itself or when the maker does something, and the draft stays here until then. */
export const LATER: Word[] = ['offline', 'try_later', 'slow_down', 'disconnected', 'not_connected', 'enough_for_today', 'wrong_day', 'helper_too_old']

/** The site drops a video that isn't there three hours after it was started. */
const DROPPED_AFTER = 3 * 60 * 60_000 - 5 * 60_000

export type Synced =
  /** The site has this draft as it is here. */
  | { at: 'site' }
  | { at: 'here'; why: Word }
  /** Someone else changed it, and `draft` is now what the site has. */
  | { at: 'changed'; draft: Draft }
  /** The maker posted it or took it over, and `draft` is now what they made of it. */
  | { at: 'closed'; draft: Draft }
  | { at: 'gone' }

/**
 * `adopt` is for when another computer has today's draft: go on with that one, or leave everything as it is. `looked` is for
 * when the site was asked a moment ago. What has no place in the draft any more goes to keepNotSent.
 */
export async function sync(project: Project, draft: Draft, { adopt = true, looked = false } = {}): Promise<Synced> {
  if (!isConnected()) return { at: 'here', why: 'not_connected' }
  const save = () => saveDraft(project, draft)
  const wereTried = draft.tried.some((words) => sameDraft(words, draft))
  try {
    for (let tries = 0; ; tries++) {
      try {
        const before = !(looked && tries === 0) && await look(project, draft)
        if (before) return before
        await sendWords(project, draft, save)
        await sendPictures(project, draft, save)
        return await look(project, draft) ?? { at: 'site' }
      } catch (error) {
        const word = wordOf(error)
        if (word === 'draft_gone' && !draft.site && !wereTried && tries === 0) {
          // An earlier try arrived and the maker threw that away, but these words they haven't seen.
          draft.id = randomUUID()
          draft.tried = []
          save()
        } else if (word === 'draft_gone') return { at: 'gone' }
        // The site takes words for about a day after a draft's own. A draft that already was there stays as it is.
        else if (word === 'wrong_day' && draft.site && draft.day !== today()) startOver(project, draft)
        // Someone was faster between two steps. Looking again says what they did.
        else if (word !== 'draft_changed' || tries > 2) throw error
        else if (!draft.site) {
          const id = idIn(error)
          if (id && id !== draft.id) {
            if (!adopt) throw error
            return await goOnWith(id, project, draft)
          }
        }
      }
    }
  } catch (error) {
    const why = wordOf(error)
    if (why && LATER.includes(why)) return { at: 'here', why }
    throw error
  }
}

/** Another computer started today's draft, and a project has one a day. */
async function goOnWith(id: string, project: Project, mine: Draft): Promise<Synced> {
  const draft: Draft = { ...mine, id, tried: [], removed: [], pictures: [], site: blank(project) }
  const theirs = await readSite(id)
  if (!theirs) throw refusal('draft_changed')
  Object.assign(draft, { headline: '', body: '', link: undefined })
  take(project, draft, theirs, () => {})
  // Its pictures come first. A post has room for four.
  const room = Math.max(0, POST.mediaMax - draft.pictures.length)
  keepNotSent(project, notSentWith(sameDraft(wordsOf(theirs), mine) ? undefined : mine, mine.pictures.slice(room)))
  draft.pictures.push(...mine.pictures.slice(0, room))
  saveDraft(project, draft)
  deleteFile(project, mine)
  return { at: 'changed', draft }
}

const blank = (project: Project): NonNullable<Draft['site']> => ({
  api: apiAddress(), project: onSite(project)!.id, version: 0, audience: 'friends', posted: false, handEdited: false, ready: false, headline: '', body: '',
})

/** Null when the site doesn't have it, or not any more. */
export async function readSite(id: string, options?: AskOptions): Promise<DraftReply | null> {
  try {
    return await askSite<DraftReply>('GET', computerRoutes.draft(id), undefined, options)
  } catch (error) {
    if (wordOf(error) === 'not_found') return null
    throw error
  }
}

/** Reads what the site has into `draft`. Returns nothing when it is what was expected. */
export async function look(project: Project, draft: Draft, options?: AskOptions): Promise<Synced | undefined> {
  if (!draft.site && !(draft.tried.length && onSite(project))) return
  const theirs = await readSite(draft.id, options)
  if (theirs) {
    // Words were sent and nobody heard back, but they did arrive.
    draft.site ??= { ...blank(project), ...draft.tried.at(-1) }
    return takeIn(project, draft, theirs)
  }
  if (draft.site) return { at: 'gone' }
  draft.tried = []
  saveDraft(project, draft)
}

/** Puts what the site has into a draft that is there, and saves it. */
export async function takeIn(project: Project, draft: Draft, theirs: DraftReply): Promise<Synced | undefined> {
  const taken = take(project, draft, theirs)
  await learnFrom(project, draft)
  return taken
}

function take(project: Project, draft: Draft, theirs: DraftReply, save = () => saveDraft(project, draft)): Synced | undefined {
  const before = fingerprint(draft)
  const site = draft.site!
  // Only the maker formats a draft, and then it's theirs. Here it's kept as people read it, without the signs.
  const now = wordsOf({ ...theirs, body: plainWords(theirs) })
  const mine = wordsOf(draft)
  const sent = wordsOf(site)
  const posted = theirs.status === 'posted'
  const closed = posted || theirs.handEdited
  const isExpected = [sent, ...draft.tried].some((words) => sameDraft(words, now))
  const media = new Map(theirs.media.map((item) => [item.id, item]))
  const isReady = (picture: Picture) => media.get(siteIdOf(picture))?.state === 'ready'
  // The rest of a video goes on by itself, also when the draft is the maker's.
  const isComing = (picture: Picture) => !!picture.sending && media.has(siteIdOf(picture))
  const isLost = (closed || !isExpected) && !sameDraft(mine, sent) && !sameDraft(mine, now)
  keepNotSent(project, notSentWith(isLost ? mine : undefined, closed ? draft.pictures.filter((picture) => !picture.up && !isReady(picture) && !isComing(picture)) : []))
  if (closed && !isExpected) draft.makerChanged = { before: draft.makerChanged?.before ?? sent, after: now }
  if (closed || !isExpected) Object.assign(draft, { link: undefined }, now)
  Object.assign(site, { link: undefined }, now, { version: theirs.version, audience: theirs.audience, posted, handEdited: theirs.handEdited })

  draft.removed = draft.removed.filter((id) => media.has(id) && !closed)
  draft.pictures = draft.pictures.filter((picture) => (picture.up ? media.has(siteIdOf(picture)) : !closed || isReady(picture) || isComing(picture)))
  // Before it can have been dropped, a video that is gone was taken out by the maker. With the outbox gone, its sending stops.
  const outbox = readOutbox(project.id)
  const isLate = (picture: Picture) => outbox?.media === siteIdOf(picture) && Date.now() - outbox.at >= DROPPED_AFTER
  const taken = draft.pictures.filter((picture) => picture.video && picture.sending && !picture.up && !media.has(siteIdOf(picture)) && !isLate(picture))
  if (taken.length) {
    draft.pictures = draft.pictures.filter((picture) => !taken.includes(picture))
    if (taken.some((picture) => siteIdOf(picture) === outbox?.media)) dropOutbox(project.id)
  }
  for (const picture of draft.pictures) {
    const item = media.get(siteIdOf(picture))
    if (item?.state === 'ready') Object.assign(picture, { up: true, alt: item.alt, ...(picture.video && { sending: undefined, width: item.width ?? 16, height: item.height ?? 9 }) })
    // It didn't get there in time, and that id is used up.
    else if (!item && picture.video && picture.sending) Object.assign(picture, { sending: undefined, begun: false, siteId: randomUUID() })
  }
  for (const { id, kind, alt, state, width, height } of theirs.media) {
    if (state !== 'ready' || draft.removed.includes(id) || draft.pictures.some((picture) => siteIdOf(picture) === id)) continue
    draft.pictures.push({ id, alt, width: width ?? 1, height: height ?? 1, ...(kind === 'video' && { video: true as const }), up: true })
  }
  // In the order the site shows them, and then the ones that aren't there yet.
  const places = [...media.keys()]
  const placeOf = (picture: Picture) => (places.indexOf(siteIdOf(picture)) + places.length + 1) % (places.length + 1)
  draft.pictures.sort((a, b) => placeOf(a) - placeOf(b))
  save()
  if (posted) {
    rememberPosted(project, draft)
    dropVideos(project, draft)
  }
  if (closed) return { at: 'closed', draft }
  return fingerprint(draft) === before ? undefined : { at: 'changed', draft }
}

/** The draft that is in the way, when the site says which. */
export const idIn = (error: unknown) => (error as { more?: { id?: string } }).more?.id

export const siteIdOf = ({ id, siteId }: Picture) => siteId ?? id

async function sendWords(project: Project, draft: Draft, save: () => void): Promise<void> {
  const { id } = await siteProject(project)
  const words = wordsOf(draft)
  if (draft.site && sameDraft(draft.site, words)) return
  if (!draft.tried.some((tried) => sameDraft(tried, words))) draft.tried = [...draft.tried, words].slice(-10)
  // After a try without an answer, `look` has just said that it didn't arrive.
  if (!draft.site) draft.day = today()
  save()
  // Only when it changes: a server that is older than links on drafts then has nothing to leave out.
  const { link = '', ...text } = words
  const isNewLink = link !== (draft.site?.link ?? '')
  const request = { project: id, day: draft.day, draft: draft.id, ...text, ...(isNewLink && { link }), agent: draft.agent ?? connectingAgent() }
  let saved: SaveDraftReply
  try {
    saved = await askSite<SaveDraftReply>('PUT', computerRoutes.drafts, { ...request, baseVersion: draft.site?.version ?? null })
  } catch (error) {
    if (wordOf(error) === 'not_found') {
      project.gone = true
      saveProject(project)
      throw refusal('project_gone')
    }
    if (wordOf(error) !== 'bad_link') throw error
    // The site knows more reasons against it than this helper. Everything else can still go.
    draft.link = draft.site?.link
    save()
    throw badLink()
  }
  if (isNewLink && saved.link === undefined) Object.assign(draft, { link: undefined, linkNotTaken: true })
  draft.site = { ...(draft.site ?? blank(project)), link: undefined, ...wordsOf(draft), version: saved.version, ready: false }
  draft.tried = []
  save()
}

async function sendPictures(project: Project, draft: Draft, save: () => void): Promise<void> {
  const site = draft.site!
  for (const mediaId of [...draft.removed]) {
    try {
      site.version = (await askSite<MediaReply>('POST', computerRoutes.removeMedia, { mediaId })).version
    } catch (error) {
      // Gone already, or the maker's own, and then it shows up again when the draft is read.
      if (wordOf(error) !== 'not_found') throw error
    }
    site.ready = false
    draft.removed = draft.removed.filter((id) => id !== mediaId)
    save()
    if (readOutbox(project.id)?.media === mediaId) dropOutbox(project.id)
  }
  for (const picture of draft.pictures.filter(({ up }) => !up)) {
    try {
      await (picture.video ? startVideo : sendPicture)(project, draft, picture, save)
    } catch (error) {
      const word = wordOf(error)
      if (!word || !ABOUT_THE_PICTURE.includes(word)) throw error
      // It will never go up, and nothing behind it would either.
      draft.pictures = draft.pictures.filter((one) => one !== picture)
      if (picture.begun) draft.removed.push(siteIdOf(picture))
      save()
      throw refusal(word, { takenOut: { mediaId: picture.id, alt: picture.alt } }, `${(error as Error).message} It was taken out of the draft, ` +
        'and everything else is still there. get_status (vibesquad draft status) shows it as it is now.')
    }
  }
}
const ABOUT_THE_PICTURE: Word[] = ['no_file', 'wrong_kind', 'too_big', 'private_data_in_picture', 'one_video', 'video_too_long', 'video_off']

async function sendPicture(project: Project, draft: Draft, picture: Picture, save: () => void): Promise<void> {
  const path = ownPicture(project.id, picture)
  if (!path) throw refusal('no_file', {}, 'A picture of this draft isn’t on this computer any more.')
  const contents = readFileSync(path)
  const finish = async () => {
    const { full } = await askSite<MediaReply>('POST', computerRoutes.finishMedia, {
      mediaId: siteIdOf(picture), stage: picture.stage, bar: picture.bar, ...(picture.full && { full: true }),
    })
    const file = ownPicture(project.id, { file: picture.full })
    picture.up = true
    // Tried once: the picture is in the draft without it too.
    picture.full = undefined
    draft.site!.ready = false
    save()
    if (full && file) await sendFull(siteIdOf(picture), file, full.uploadUrl).catch(() => {})
  }
  if (picture.begun) {
    // The file can have arrived in an earlier try, and the site takes each file only once.
    try {
      return await finish()
    } catch (error) {
      if (wordOf(error) !== 'not_found') throw error
      // It didn't, and that id is used up.
      picture.siteId = randomUUID()
    }
  }
  picture.begun = true
  save()
  const { uploadUrl } = await askSite<StartMediaReply>('POST', computerRoutes.startMedia, {
    draft: draft.id, type: picture.type, bytes: contents.length, alt: picture.alt, mediaId: siteIdOf(picture),
  })
  if (uploadUrl !== null) await upload(uploadUrl, contents, picture.type!)
  await finish()
}

/** Gets the video a place on the site, and leaves the sending to the desk. */
export async function startVideo(project: Project, draft: Draft, picture: Picture, save: () => void, tries = 0): Promise<void> {
  if (picture.sending) return
  if (!ownPicture(project.id, picture)) throw refusal('no_file', {}, 'The video of this draft isn’t on this computer any more.')
  const start = () => askSite<StartMediaReply>('POST', computerRoutes.startMedia, {
    draft: draft.id, type: picture.type, bytes: picture.bytes, alt: picture.alt, mediaId: siteIdOf(picture), seconds: picture.seconds,
  }).catch((error) => {
    // A site that is older than videos from a computer.
    throw wordOf(error) === 'not_understood' ? refusal('video_off') : error
  })
  picture.begun = true
  save()
  const { uploadUrl } = await start().catch((error) => {
    if (wordOf(error) !== 'not_found') throw error
    picture.siteId = randomUUID()
    save()
    return start()
  })
  writeOutbox(project.id, { media: siteIdOf(picture), file: picture.file!, link: uploadUrl, api: apiAddress(), at: Date.now(), tries })
  picture.sending = true
  draft.site!.ready = false
  save()
  await wakeSender()
}

/** Has the desk send what is waiting. Without a desk, a later answer does this again. */
export const wakeSender = () => ensureDesk().then((desk) => tellDesk(desk, 'send')).catch(() => false)

async function sendFull(mediaId: string, file: string, uploadUrl: string | null): Promise<void> {
  if (uploadUrl !== null) await upload(uploadUrl, readFileSync(file), 'image/webp')
  await askSite<FinishFullReply>('POST', computerRoutes.finishFull, { mediaId })
}

/** The project on the site. Finds it by its name, and makes it when there is none. */
export async function siteProject(project: Project, pickAddress = true): Promise<NonNullable<Project['site']>> {
  if (project.gone) throw refusal('project_gone')
  const known = onSite(project)
  if (known) return known
  const me = await askSite<MeReply>('GET', computerRoutes.me)
  const use = ({ id, slug }: ProjectReply) => {
    project.site = { api: apiAddress(), id, slug }
    saveProject(project)
    return project.site
  }
  const same = byName(me, project.name)
  if (same) {
    // The site doesn't say what it has about it.
    Object.assign(project, { name: same.name, description: undefined, link: undefined, address: undefined })
    return use(same)
  }
  project.address ??= addressFor(project.name)
  for (let tries = 0; ; tries++) {
    // Saved before it is asked for: the same request again gives the same project, also after a lost reply.
    saveProject(project)
    const { name, description, link, address: slug } = project
    try {
      return use(await askSite<ProjectReply>('POST', computerRoutes.projects, { name, description, link, slug }))
    } catch (error) {
      const { ideas } = (error instanceof Refusal ? error.more : {}) as { ideas?: string[] }
      if (wordOf(error) !== 'address_taken') throw error
      const free = ideas?.find(isProjectSlug)
      project.address = undefined
      if (!pickAddress || !free || tries > 3) {
        saveProject(project)
        throw error
      }
      project.address = free
    }
  }
}

const plainName = (name: string) => name.trim().toLowerCase()
export const byName = ({ projects }: MeReply, name: string) => projects.find((project) => plainName(project.name) === plainName(name))

function addressFor(name: string): string {
  const slug = toSlug(name)
  // Not every name has letters an address can have.
  return isProjectSlug(slug) ? slug : `${slug || 'project'}-${randomUUID().slice(0, 6)}`
}

/** Tells the site that the maker can look at it, as the version it was just read as. */
export async function markReady(project: Project, draft: Draft): Promise<void> {
  const { version } = draft.site!
  await askSite<ReadyReply>('POST', computerRoutes.ready(draft.id), { version })
  draft.site!.ready = true
  saveDraft(project, draft)
}

/**
 * Reads what the maker chose for each project, for the hook, which never asks the site itself. Without this, suggestions that
 * they turned on again stay away until an agent asks for something.
 */
export async function refreshModes(): Promise<void> {
  if (!allProjects().some(onSite) || !isConnected()) return
  const { projects } = await askSite<MeReply>('GET', computerRoutes.me, undefined, { timeout: 5000, quietly: true })
  for (const { id } of allProjects().filter(onSite)) {
    await holding(projectPath(id, 'lock'), () => {
      const project = readProject(id)
      if (project) noteMode(project, projects.find((one) => one.id === onSite(project)?.id)?.mode)
    })
  }
}
