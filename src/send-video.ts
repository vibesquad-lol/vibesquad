import type { FileHandle } from 'node:fs/promises'
import { open } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import { setTimeout as sleep } from 'node:timers/promises'
import { computerRoutes, type MediaReply } from '@vibesquad/core'
import { askSite, isConnected } from './api.ts'
import { currentDraft, dropOutbox, type Outbox, ownPicture, readOutbox, saveDraft } from './drafts.ts'
import { holding } from './lock.ts'
import { log } from './log.ts'
import { apiAddress } from './places.ts'
import { allProjects, type Project, projectPath, readProject } from './projects.ts'
import { look, siteIdOf, startVideo } from './site.ts'
import { readPart } from './video.ts'
import { type Word, wordOf } from './words.ts'

// The desk sends videos, so that no agent waits for one and it goes on when the agent is gone. The file goes to where videos are
// kept, to a link that is only for this one. The computer's key never goes there.

/** The site drops one that isn't there after three hours. */
const TOO_OLD = 24 * 60 * 60_000
export const videosToSend = (): Project[] => allProjects().filter(({ id }) => {
  const video = readOutbox(id)
  return video && video.api === apiAddress() && Date.now() - video.at < TOO_OLD
})

const isSame = (one: Outbox | null, video: Outbox) => one?.media === video.media && one.link === video.link

/** Sends what a project has to send, and waits until the site has it ready. What goes wrong for now is tried again later. */
export async function deliver({ id }: Pick<Project, 'id'>): Promise<void> {
  const video = readOutbox(id)
  if (!video || !isConnected()) return
  const isWanted = () => isSame(readOutbox(id), video)
  const path = ownPicture(id, video)
  if (!path) return settle(id, video, 'no_file')
  if (video.link) {
    const file = await open(path)
    try {
      const sent = await sendFile(video.link, file, (await file.stat()).size, isWanted)
      if (sent === 'refused') {
        await startAgain(id, video)
        return await deliver({ id })
      }
      if (sent !== 'sent') return
    } finally {
      await file.close()
    }
  }
  for (const until = Date.now() + 15 * 60_000; isWanted() && Date.now() < until; await sleep(2000)) {
    try {
      const { waiting } = await askSite<MediaReply>('POST', computerRoutes.finishMedia, { mediaId: video.media }, { quietly: true })
      if (!waiting) return await settle(id, video)
    } catch (error) {
      const word = wordOf(error)
      if (word === 'wrong_kind' || word === 'video_too_long') return await settle(id, video, word)
      // Taken out, or the maker's now. Then the site finishes it.
      if (word === 'not_found' || word === 'draft_changed' || word === 'draft_gone') return await settle(id, video)
      if (word !== 'offline' && word !== 'try_later' && word !== 'slow_down') throw error
    }
  }
}

/** It's over: the draft is read again, and says it when the video can't be used. */
const settle = (id: string, video: Outbox, why?: Word) => holding(projectPath(id, 'lock'), async () => {
  if (!isSame(readOutbox(id), video)) return
  const project = readProject(id)
  const draft = project && currentDraft(project)
  if (project && draft?.site) {
    const picture = draft.pictures.find((one) => siteIdOf(one) === video.media)
    if (why && picture) {
      draft.pictures = draft.pictures.filter((one) => one !== picture)
      draft.removed.push(video.media)
      draft.videoProblem = why
      saveDraft(project, draft)
    }
    await look(project, draft, { quietly: true })
  }
  dropOutbox(id)
})

/** The link doesn't work any more. The site gives another, unless the video isn't wanted there. */
export const startAgain = (id: string, video: Outbox) => holding(projectPath(id, 'lock'), async () => {
  if (!isSame(readOutbox(id), video)) return
  const project = readProject(id)
  const draft = project && currentDraft(project)
  if (!project || !draft?.site) return dropOutbox(id)
  // With the outbox still there, so it's known how old the link is.
  const synced = await look(project, draft, { quietly: true })
  // By its file: a video that the site dropped has another id now.
  const picture = draft.pictures.find((one) => one.file === video.file && !one.up)
  if (synced?.at === 'gone' || !picture || draft.site.handEdited) return dropOutbox(id)
  picture.sending = undefined
  // What goes wrong for now leaves the outbox, and is tried again in a minute.
  if (video.tries < 3) return startVideo(project, draft, picture, () => saveDraft(project, draft), video.tries + 1)
  dropOutbox(id)
  draft.pictures = draft.pictures.filter((one) => one !== picture)
  draft.removed.push(siteIdOf(picture))
  draft.videoProblem = 'video_not_sent'
  saveDraft(project, draft)
})

/** `status` is 0 when no answer came. */
type Answer = { status: number; has: number | null }

/** One request with a part of the file. It has nothing in it that says who sends it. */
function put(link: URL, body: Buffer, range: string): Promise<Answer> {
  const onThisComputer = link.protocol === 'http:'
  return new Promise((resolve) => {
    const request = (onThisComputer ? http : https).request(link, {
      method: 'PUT', headers: { 'content-length': body.length, 'content-range': range },
      agent: onThisComputer ? new http.Agent() : undefined, rejectUnauthorized: true,
    }, (response) => {
      response.resume()
      const last = /^bytes=0-(\d+)$/.exec(String(response.headers.range))?.[1]
      const done = () => resolve({ status: response.statusCode ?? 0, has: last === undefined ? null : Number(last) + 1 })
      response.on('end', done).on('error', done)
    })
    // A connection can die without a word.
    request.setTimeout(60_000, () => request.destroy())
    request.on('error', () => resolve({ status: 0, has: null }))
    request.end(body)
  })
}

const UNIT = 256 * 1024
const PART_MOST = 8 * 1024 * 1024
export const PATIENCE = { pause: 2000, stuck: 60_000 }

/**
 * Sends the file in parts, as the site does (site/src/data/video.ts), and first asks how much of it is there. `stopped`: it
 * got nowhere for a minute. `refused`: this link won't do any more. `unwanted`: it was taken out meanwhile.
 */
export async function sendFile(address: string, file: FileHandle, size: number, isWanted = () => true): Promise<'sent' | 'stopped' | 'refused' | 'unwanted'> {
  const link = new URL(address)
  // Only a stand-in is on this computer, and only when the site is one too.
  if (link.protocol !== 'https:' && !(link.hostname === '127.0.0.1' && apiAddress().startsWith('http:'))) return 'refused'
  const isGood = (status: number) => status >= 200 && status < 300
  const isRefused = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429
  let from = 0, furthest = -1, part = UNIT, isKnown = false
  let since = Date.now()
  while (isWanted()) {
    const to = size - from < part + UNIT ? size : from + part
    const began = Date.now()
    const { status, has } = isKnown ? await put(link, await readPart(file, from, to), `bytes ${from}-${to - 1}/${size}`)
      : await put(link, Buffer.alloc(0), `bytes */${size}`)
    if (isGood(status)) return 'sent'
    if (isRefused(status)) return 'refused'
    if (status === 308) {
      // Without a number, nothing is there yet, or not a byte of this part.
      const next = Math.min(has ?? (isKnown ? from : 0), size)
      if (next > furthest) [furthest, since] = [next, Date.now()]
      if (isKnown && next > from) {
        // Until one part takes about two seconds.
        const inTime = Math.floor((to - from) * 2000 / Math.max(1, Date.now() - began) / UNIT) * UNIT
        part = Math.min(PART_MOST, 2 * part, Math.max(UNIT, inTime))
      }
      const isStuck = isKnown && next <= from
      ;[from, isKnown] = [next, true]
      if (!isStuck) continue
    } else {
      // It was cut, so what arrived isn't known.
      isKnown = false
      part = UNIT
    }
    if (Date.now() - since >= PATIENCE.stuck) return 'stopped'
    await sleep(PATIENCE.pause)
  }
  return 'unwanted'
}

/** For the desk: one at a time for each project, however often it is asked. */
export function makeSender() {
  const busy = new Map<string, Promise<void>>()
  return () => {
    for (const project of videosToSend()) {
      if (busy.has(project.id)) continue
      busy.set(project.id, deliver(project).catch((error) => log('video', wordOf(error) ?? (error as Error).name)).finally(() => busy.delete(project.id)))
    }
    return busy.size > 0
  }
}
