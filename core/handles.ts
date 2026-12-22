/** Words the site needs for its own addresses, or that would look like us. The database keeps the same list, and a test compares the two. */
export const RESERVED_HANDLES = [
  'projects', 'posts', 'drafts', 'friends', 'main', 'public', 'new', 'settings', 'connect', 'sign-in', 'sign-up',
  'login', 'logout', 'auth', 'welcome', 'api', 'admin', 'support', 'privacy', 'abuse', 'help', 'about', 'terms',
  'search', 'feedback', 'notifications', 'assets', 'www', 'vibesquad', 'reports', 'account', 'dev',
  'feed', 'explore', 'team', 'security', 'official', 'staff', 'status', 'blog', 'download', 'install', 'legal',
  'contact', 'home', 'vibesquad-support', 'vibesquad-team', 'vibesquad-help', 'vibesquad-admin', 'vibesquad-staff',
  'vibesquad-official', 'vibesquad-security', 'vibesquad-news', 'fixie-labs', 'fixielabs', 'administrator',
  'moderator', 'moderators', 'mod', 'mods', 'owner', 'root', 'system', 'everyone', 'everybody', 'anyone', 'nobody',
  'you', 'user', 'users', 'people', 'person', 'profile', 'profiles', 'project', 'post', 'draft', 'friend', 'likes',
  'messages', 'inbox', 'invite', 'invites', 'discover', 'trending', 'popular', 'latest', 'news', 'press', 'jobs',
  'careers', 'faq', 'docs', 'guide', 'guides', 'pricing', 'billing', 'payments', 'shop', 'store', 'events',
  'community', 'signin', 'signup', 'signout', 'sign-out', 'log-in', 'log-out', 'register', 'password', 'verify',
  'verified', 'callback', 'oauth', 'accounts', 'report', 'block', 'blocked', 'safety',
  'moderation', 'trust', 'rules', 'guidelines', 'conduct', 'copyright', 'cookies', 'dmca', 'helper', 'computer',
  'computers', 'agent', 'agents', 'cli', 'plugin', 'plugins', 'app', 'apps', 'ios', 'android', 'mobile', 'web',
  'email', 'mail', 'postmaster', 'webmaster', 'hostmaster', 'noreply', 'no-reply', 'code', 'media', 'images', 'files',
  'static', 'cdn', 'icon', 'favicon', 'robots', 'sitemap', 'rss', 'changelog', 'releases', 'updates', 'roadmap',
  'beta', 'open-source', 'null', 'undefined', 'none', 'unknown', 'anonymous', 'deleted', 'test', 'demo', 'example',
  'start', 'get-started', 'getting-started',
]

export const HANDLE_MIN = 3
export const HANDLE_MAX = 20

export type HandleProblem = 'short' | 'long' | 'characters' | 'reserved'

export function handleProblem(handle: string): HandleProblem | null {
  if (handle.length < HANDLE_MIN) return 'short'
  if (handle.length > HANDLE_MAX) return 'long'
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(handle)) return 'characters'
  if (RESERVED_HANDLES.includes(handle)) return 'reserved'
  return null
}

/** A handle made from an account's name, or '' when the name doesn't give a good one. */
export function suggestHandle(name: string | undefined): string {
  const handle = (name ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, HANDLE_MAX)
    .replace(/-$/, '')
  return handleProblem(handle) ? '' : handle
}

export function handleIdeas(name: string, handle: string): string[] {
  const fromName = suggestHandle(name)
  const ideas = [fromName]
  for (const stem of [fromName, handle].filter(Boolean)) {
    for (const number of [2, 3, 4, 5]) {
      ideas.push(`${stem.slice(0, HANDLE_MAX - 2).replace(/-$/, '')}-${number}`)
    }
  }
  return [...new Set(ideas)].filter((idea) => idea !== handle && !handleProblem(idea))
}
