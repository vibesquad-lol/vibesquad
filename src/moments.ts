import { readJson, writeJson } from './files.ts'
import { holding } from './lock.ts'
import { type Project, projectPath } from './projects.ts'

const HOUR = 60 * 60_000
/** After a push. Nobody sees the question, so this only keeps offers rare. */
const HALF_AN_HOUR = HOUR / 2
const TURNS = 5

/**
 * All that is written down about a maker's work: how many turns ended since the agent was last asked, and when that was.
 * `since` is when counting started, for a project that doesn't say when it was set up.
 */
type Moments = { turns: number; askedAt?: number; since?: number }

export const shouldAsk = ({ turns, askedAt, pushed }: Moments & { pushed: boolean }, now: number) =>
  isTime(askedAt, now, HALF_AN_HOUR) && (pushed || (turns >= TURNS && isTime(askedAt, now, HOUR)))

const isTime = (askedAt: number | undefined, now: number, pause: number) => !isPast(askedAt, now) || now - askedAt >= pause

/** A time that is still to come is from a clock that was wrong, and doesn't count. */
const isPast = (time: number | undefined, now: number): time is number => Number.isFinite(time) && time! <= now

function read(path: string, now: number): Moments {
  const { turns, askedAt, since } = readJson<Partial<Moments>>(path) ?? {}
  return {
    turns: Number.isInteger(turns) && turns! >= 0 && turns! < 1e6 ? turns! : 0,
    ...(isPast(askedAt, now) && { askedAt }), ...(isPast(since, now) && { since }),
  }
}

type HasPushed = (since: number) => boolean
type Counted = Pick<Project, 'id' | 'since'>

/** One agent at a time. */
const inTurn = <T>(id: string, now: number, work: (before: Moments, save: (moments: Moments) => void) => T): Promise<T> =>
  holding(projectPath(id, 'moments.lock'), () => {
    const path = projectPath(id, 'moments.json')
    return work(read(path, now), (moments) => writeJson(path, moments))
  }, 1500)

/** Whether something was pushed since the last question, or since counting started. */
function pushedSince({ askedAt, since }: Moments, hasPushed: HasPushed): boolean {
  try {
    return hasPushed(askedAt ?? since!)
  } catch {
    // Git was too slow, or its records can't be read. The turn still counts.
    return false
  }
}

const startOf = ({ since }: Counted, moments: Moments, now: number) => (isPast(since, now) ? since : moments.since ?? now)

/** Counts a turn that ended. True when it's the moment for a question, and that stays so until `noteAsked`. */
export const countTurn = (project: Counted, hasPushed: HasPushed, now = Date.now()): Promise<boolean> =>
  inTurn(project.id, now, (before, save) => {
    const moments = { ...before, turns: before.turns + 1 }
    const since = startOf(project, before, now)
    if (moments.askedAt === undefined && !isPast(project.since, now)) moments.since = since
    save(moments)
    return isTime(moments.askedAt, now, HALF_AN_HOUR) && shouldAsk({ ...moments, pushed: pushedSince({ ...moments, since }, hasPushed) }, now)
  })

/** In the middle of a turn. True when there was a push and it's the moment, and then only for the first one who asks. */
export const askAfterPush = (project: Counted, hasPushed: HasPushed, now = Date.now(), claims = true): Promise<boolean> =>
  inTurn(project.id, now, (before, save) => {
    if (!isTime(before.askedAt, now, HALF_AN_HOUR) || !pushedSince({ ...before, since: startOf(project, before, now) }, hasPushed)) return false
    if (claims) save({ turns: 0, askedAt: now })
    return true
  })

/** For a question that was left at `left` and is handed over now. False when another one was asked since. */
export const noteAsked = ({ id }: Pick<Project, 'id'>, left: number, now = Date.now()): Promise<boolean> =>
  inTurn(id, now, ({ askedAt }, save) => {
    if (askedAt !== undefined && askedAt >= left) return false
    save({ turns: 0, askedAt: now })
    return true
  })
