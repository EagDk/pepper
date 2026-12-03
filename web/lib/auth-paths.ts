// Who may open what. Every page needs a signed-in user except signing in itself; the proxy
// redirects on that, and each page checks again through the DAL (lib/dal.ts).
// /api/ingest is not covered: the proxy does not run on /api, and the agent signs in with a
// bearer token instead of a session.

/** Paths anyone may open: signing in, and the link the sign-in email points at. */
const PUBLIC_PATHS = ['/login', '/auth']

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

/** Where the proxy sends a request instead, or null to let it through. */
export function authRedirect(pathname: string, search: string, signedIn: boolean): string | null {
  if (!signedIn && !isPublicPath(pathname)) {
    return pathname === '/' ? '/login' : `/login?next=${encodeURIComponent(pathname + search)}`
  }
  if (signedIn && pathname === '/login') return '/'
  return null
}

/** The cookie that carries `next` from the login form to /auth/callback. */
export const NEXT_COOKIE = 'wfs_next'

/** Only same-site paths, so `next` can't be turned into an open redirect. */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith('/')) return '/'
  // "//host" and "/\host" both leave the site in a browser.
  if (value.startsWith('//') || value.startsWith('/\\')) return '/'
  return value
}
