export const PROJECT_SLUG_MAX = 60

export function isProjectSlug(slug: string): boolean {
  return slug.length <= PROJECT_SLUG_MAX && slug !== 'new' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)
}

export function toSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, PROJECT_SLUG_MAX)
    .replace(/-$/, '')
}

export function slugIdeas(name: string, handle: string, count = 3): string[] {
  const slug = toSlug(name)
  if (!slug) return []
  return Array.from({ length: count }, (_, n) => (n ? `${handle}-${n + 1}` : handle)).map((suffix) =>
    `${slug.slice(0, PROJECT_SLUG_MAX - suffix.length - 1).replace(/-$/, '')}-${suffix}`,
  )
}
