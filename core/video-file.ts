export const videoTypes = ['video/mp4', 'video/quicktime', 'video/webm'] as const
export const videoSecondsMost = 180
/** A clip of 180 s can come out a little longer once it's converted. */
export const videoSecondsSlack = 0.5
export const videoBytesMost = 1024 ** 3

/** The most videos one `media/watch` takes. */
export const watchMost = 20
/** `links` has the videos this person may watch, by id, and no word about the others. Each works for `seconds`. */
export type WatchReply = { seconds: number; links: Record<string, string> }
