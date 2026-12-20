import { readJson, writeJson } from './files.ts'
import { holding } from './lock.ts'
import { type Project, projectPath } from './projects.ts'

const HOUR = 60 * 60_000
const TURNS = 5

/**
 * All that is written down about a maker's work: how many turns ended since the agent was last asked, and when that was.
 * `since` is when counting started, for a project that doesn't say when it was set up.
 */
type Moments = { turns: number; askedAt?: number; since?: number }

export const shouldAsk = ({ turns, askedAt, pushed }: Moments & { pushed: boolean }, now: number) => isTime(askedAt, now) && (pushed || turns >= TURNS)

const isTime = (askedAt: number | undefined, now: number) => !isPast(askedAt, now) || now - askedAt >= HOUR

/** A time that is still to come is from a clock that was wrong, and doesn't count. */
const isPast = (time: number | undefined, now: number): time is number => Number.isFinite(time) && time! <= now

function read(path: string, now: number): Moments {
  const { turns, askedAt, since } = readJson<Partial<Moments>>(path) ?? {}
  return {
    turns: Number.isInteger(turns) && turns! >= 0 && turns! < 1e6 ? turns! : 0,
    ...(isPast(askedAt, now) && { askedAt }), ...(isPast(since, now) && { since }),
  }
}

/**
 * Counts a turn that ended. True when this is the moment to ask for a draft, and then it's the only one for an hour, also
 * when two agents finish together.
 */
export const isGoodMoment = ({ id, since }: Pick<Project, 'id' | 'since'>, hasPushed: (since: number) => boolean, now = Date.now()): Promise<boolean> =>
  holding(projectPath(id, 'moments.lock'), () => {
    const path = projectPath(id, 'moments.json')
    const before = read(path, now)
    const moments = { ...before, turns: before.turns + 1 }
    let from = moments.askedAt ?? (isPast(since, now) ? since : moments.since)
    if (from === undefined) from = moments.since = now
    const pushed = () => {
      try {
        return hasPushed(from)
      } catch {
        // Git was too slow, or its records can't be read. The turn still counts.
        return false
      }
    }
    const asks = isTime(moments.askedAt, now) && shouldAsk({ ...moments, pushed: pushed() }, now)
    writeJson(path, asks ? { turns: 0, askedAt: now } : moments)
    return asks
  }, 1500)
