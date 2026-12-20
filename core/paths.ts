const BASE = 'https://site.invalid'

/** Where to go after signing in: an address on this site, or home. Anyone can write the link this comes from. */
export function safeNext(path: unknown): string {
  if (typeof path !== 'string' || !path.startsWith('/') || !URL.canParse(path, BASE)) return '/'
  // Parsed the way a browser does, because it drops tabs, turns \ into / and works out "..".
  const url = new URL(path, BASE)
  if (url.origin !== BASE || url.pathname.startsWith('//')) return '/'
  if (/^\/(sign-in|welcome|auth)(\/|$)/.test(url.pathname)) return '/'
  return url.pathname + url.search + url.hash
}

/**
 * For giving a `next` to the router as a parameter. useLocalSearchParams decodes a parameter that was already decoded
 * once, so without this a `%26` inside the address would arrive as `&` and split it.
 */
export const nextParam = (path: string) => path.replaceAll('%', '%25')
