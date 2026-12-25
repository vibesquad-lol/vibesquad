import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { pipeline } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'
import { finishConnect } from './after-connect.ts'
import { agentsOf, claim, connectPage, dropShared, HOUR, isJustOpened, isOld, isTheirs, type Link, links, updateLink } from './connect.ts'
import { type Desk, myVersion, previewToken, prove, readDesk } from './desk.ts'
import { drafts, ownPicture } from './drafts.ts'
import { writeJson } from './files.ts'
import { homeState } from './folder.ts'
import { log } from './log.ts'
import { canPass, failedPage, workingPage } from './pages/connected.ts'
import { connectedAlreadyPage, newerLinkPage, oldLinkPage, openedBeforePage, otherBrowserPage, twoBrowsersPage } from './pages/old-link.ts'
import { loadAssets, type Page } from './pages/page.ts'
import { previewPage } from './pages/preview.ts'
import { apiAddress, places, siteAddress } from './places.ts'
import { allProjects } from './projects.ts'
import { makeSender } from './send-video.ts'
import { type Word, wordOf } from './words.ts'

// A small web server on this computer. It shows the preview of a draft, and finishes what Connect started, also when the
// agent that asked is gone. Any web page and any program can send it a request, so it believes none of them.

const isSame = (a: string, b: string) => {
  const [one, other] = [a, b].map((text) => createHash('sha256').update(text).digest())
  return timingSafeEqual(one, other)
}

export async function runDesk(name: string, follows: boolean): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(name) || homeState() !== 'ours') return
  loadAssets()
  const codes = new Map<string, string>()
  const jobs = new Map<string, Promise<void>>()
  const heard = new Set<string>()
  /** False when there is no video to send. */
  const sendVideos = makeSender()
  let lastUse = Date.now()

  // Node looks for connections that are too slow only as often as it's told to here.
  const limits = { maxHeaderSize: 16 * 1024, headersTimeout: 4000, requestTimeout: 5000, connectionsCheckingInterval: 1000, keepAliveTimeout: 1000 }
  const server = createServer(limits, (request, response) => {
    answer(request, response).catch((error) => {
      log('desk', (error as Error).stack ?? String(error))
      if (!response.headersSent) nothing(response)
      response.end()
    })
  })
  server.maxConnections = 100
  // The browser can still have a link with the port of the desk before this one.
  const before = readDesk()
  const port = await listen(before?.port ?? 0).catch(() => listen(0))
  // Anyone can have had the port since the last desk was gone, and heard the addresses that browsers still asked it for.
  const secret = follows && before?.port === port ? before.secret : randomBytes(32).toString('base64url')
  writeJson(places.desk(), { port, pid: process.pid, version: myVersion(), secret, name, api: apiAddress(), site: siteAddress() } satisfies Desk)

  // One can have been left halfway.
  sendVideos()
  setInterval(() => {
    const isWaiting = links().some(({ status, at }) => status === 'waiting' && Date.now() - at < 24 * HOUR)
    const isIdle = !sendVideos() && !jobs.size && Date.now() - lastUse > HOUR && !isWaiting
    if (isIdle || readDesk()?.name !== name || homeState() !== 'ours') process.exit(0)
  }, 60_000)

  function listen(port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject)
        resolve((server.address() as AddressInfo).port)
      })
    })
  }

  async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { method, headers } = request
    const [path, search = ''] = request.url!.split('?')
    // Another name for this computer is how a web page gets past the browser's own rules.
    if (headers.host !== `127.0.0.1:${port}`) return nothing(response)
    if (path === '/desk') return forHelpers(request, response)
    if (method !== 'GET' || (headers.origin !== undefined && headers.origin !== `http://127.0.0.1:${port}`)) return nothing(response)

    const [, token, picture] = /^\/d\/([\w-]{43})\/([0-9a-f-]{36})?$/.exec(path) ?? []
    if (token) return showDraft(response, token, picture, headers.range)
    // The rest is for a browser that goes to the page itself, and not for one that only looks ahead or that another page asks.
    if (!['navigate', undefined].includes(headers['sec-fetch-mode']) || headers['sec-purpose'] !== undefined) return nothing(response)
    const [, opened] = /^\/c\/([\w-]{43})$/.exec(path) ?? []
    if (opened) return open(request, response, opened)
    if (path === '/connected') return connected(request, response, new URLSearchParams(search))
    const [, page, again] = /^\/connected\/([\w-]{43})(\/again)?$/.exec(path) ?? []
    if (page) return showProgress(request, response, page, !!again)
    nothing(response)
  }

  async function forHelpers(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { method, headers } = request
    if (method !== 'POST' || headers.origin !== undefined) return nothing(response)
    let body = ''
    for await (const part of request) {
      body += part
      if (body.length > 1000) return nothing(response)
    }
    let asked: Record<string, unknown> = {}
    try {
      asked = { ...JSON.parse(body) }
    } catch {
      // Not ours.
    }
    const { do: what, once, proof } = asked
    if ((what !== 'hello' && what !== 'stop' && what !== 'send') || typeof once !== 'string' || typeof proof !== 'string' || heard.has(once) ||
      !isSame(proof, prove(secret, 'ask', port, what, once))) return nothing(response)
    heard.add(once)
    lastUse = Date.now()
    if (what === 'send') sendVideos()
    if (what === 'stop') {
      response.on('close', () => {
        server.close()
        // A key that was just made has to be saved, or it's lost.
        void Promise.race([Promise.allSettled(jobs.values()), sleep(8000)]).then(() => process.exit(0))
      })
    }
    reply(response, 200, 'application/json', JSON.stringify({ proof: prove(secret, 'answer', port, what, once) }))
  }

  function showDraft(response: ServerResponse, token: string, picture?: string, range?: string): void {
    for (const project of allProjects()) {
      const draft = drafts(project).find((one) => isSame(previewToken({ secret }, one), token))
      if (!draft) continue
      if (!picture) {
        lastUse = Date.now()
        return send(response, 200, previewPage(project, draft))
      }
      const found = draft.pictures.find(({ id }) => id === picture)
      const file = found && ownPicture(project.id, found)
      if (file && found.video) return play(response, file, found.type!, range)
      return file ? reply(response, 200, found.type!, readFileSync(file)) : nothing(response)
    }
    nothing(response)
  }

  /**
   * The link that the agent got. It belongs to the first browser that opens it: what comes after it lets someone join this
   * computer to an account, and other people on this computer can see the link go by.
   */
  async function open(request: IncomingMessage, response: ServerResponse, page: string): Promise<void> {
    const link = links().find((one) => isSame(one.page, page))
    if (!link) return nothing(response)
    lastUse = Date.now()
    if (isEnded(response, link)) return
    const isWaiting = link.status === 'waiting' && !jobs.has(link.state)
    const cookie = isWaiting && !link.cookie ? await claim(link) : undefined
    if (!cookie && !isTheirs(request, link)) {
      if (!isWaiting) return notTheirs(response, link)
      await dropShared(link)
      return send(response, 410, twoBrowsersPage(agentsOf(link), !link.project))
    }
    if (!isWaiting) return redirect(response, `/connected/${page}`)
    if (!cookie && !isJustOpened(link)) return send(response, 410, openedBeforePage(agentsOf(link), !link.project))
    redirect(response, connectPage(link, port), cookie)
  }

  /** Answers for a link that can't be used any more, whoever asks. */
  function isEnded(response: ServerResponse, link: Link): boolean {
    const isTooOld = link.status === 'waiting' && isOld(link) && !jobs.has(link.state)
    const page = link.status === 'dropped' ? newerLinkPage : link.status === 'shared' ? twoBrowsersPage : isTooOld ? oldLinkPage : undefined
    if (page) send(response, 410, page(agentsOf(link), !link.project))
    return !!page
  }

  const notTheirs = (response: ServerResponse, link: Link) => send(response, 403, (link.status === 'done' ? connectedAlreadyPage : otherBrowserPage)(agentsOf(link)))

  /** The browser comes back from the Connect page. */
  function connected(request: IncomingMessage, response: ServerResponse, query: URLSearchParams): void {
    const [code, state] = [query.get('code') ?? '', query.get('state') ?? '']
    const link = /^[\w-]{43}$/.test(code) && links().find((one) => isSame(one.state, state))
    if (!link) return nothing(response)
    if (link.status === 'waiting' && isOld(link)) void updateLink(link.state, { verifier: undefined }).catch(() => {})
    if (isEnded(response, link)) return
    if (!isTheirs(request, link)) return notTheirs(response, link)
    lastUse = Date.now()
    if (link.status === 'waiting') {
      codes.set(link.state, code)
      start(link)
    }
    // Away from the address with the code in it, so that isn't in the history or on the screen.
    redirect(response, `/connected/${link.page}`)
  }

  function showProgress(request: IncomingMessage, response: ServerResponse, page: string, again: boolean): void {
    const link = links().find((one) => isSame(one.page, page))
    if (!link || (['waiting', 'dropped', 'shared'].includes(link.status) && !jobs.has(link.state))) return nothing(response)
    if (!isTheirs(request, link)) return notTheirs(response, link)
    lastUse = Date.now()
    if (link.status === 'done') return redirect(response, siteAddress() + link.goTo)
    // The desk can have been started again in the middle of it.
    if (link.status === 'working' || (again && canPass(link.why))) start(link)
    if (again) return redirect(response, `/connected/${page}`)
    if (jobs.has(link.state)) return send(response, 200, workingPage(agentsOf(link), !link.project))
    if (isOver(link.why)) return send(response, 410, oldLinkPage(agentsOf(link), !link.project))
    send(response, 200, failedPage(link.why!, `/connected/${page}/again`, agentsOf(link), !link.project))
  }

  /** Does the work once, however often the page is loaded. */
  function start(link: Link): void {
    if (jobs.has(link.state)) return
    const job = finishConnect(link, codes.get(link.state)).then(() => void codes.delete(link.state)).catch(async (error) => {
      const why = wordOf(error)
      if (!why) log('desk', (error as Error).stack ?? String(error))
      await updateLink(link.state, { status: 'failed', why: why ?? 'unsure', ...(isOver(why) && { verifier: undefined }) }).catch(() => {})
    }).finally(() => jobs.delete(link.state))
    jobs.set(link.state, job)
  }
}

/** A new try needs a new link. */
const isOver = (why?: Word) => why === 'code_old' || why === 'code_used' || why === 'code_wrong'

const safely = {
  'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
  'cross-origin-resource-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
}

function reply(response: ServerResponse, status: number, type: string, body: string | Buffer, more: Record<string, string> = {}): void {
  response.writeHead(status, {
    ...safely, 'content-type': type, 'content-length': Buffer.byteLength(body), ...more,
  })
  response.end(body)
}

/** A video, in the parts that a browser asks for: Safari plays none that comes only whole. */
function play(response: ServerResponse, file: string, type: string, range = ''): void {
  const { size } = statSync(file)
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(range) ?? []
  const start = first ? Number(first) : last ? Math.max(0, size - Number(last)) : 0
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1
  const isPart = !!(first || last)
  if (start > end) return void response.writeHead(416, { 'content-range': `bytes */${size}` }).end()
  response.writeHead(isPart ? 206 : 200, {
    ...safely, 'content-type': type, 'content-length': end - start + 1, 'accept-ranges': 'bytes', ...(isPart && { 'content-range': `bytes ${start}-${end}/${size}` }),
  })
  pipeline(createReadStream(file, { start, end }), response, () => {})
}

const send = (response: ServerResponse, status: number, { html, policy }: Page) =>
  reply(response, status, 'text/html; charset=utf-8', html, { 'content-security-policy': policy })

/** The same for everything that isn't here, so it says nothing about what is. */
const nothing = (response: ServerResponse) => reply(response, 404, 'text/plain; charset=utf-8', 'Nothing here.\n')

const redirect = (response: ServerResponse, location: string, cookie?: string) =>
  reply(response, 303, 'text/plain; charset=utf-8', '', { location, ...(cookie && { 'set-cookie': cookie }) })
