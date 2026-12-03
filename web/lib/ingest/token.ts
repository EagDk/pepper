import { createHash, randomBytes } from 'node:crypto'

// Ingest tokens: `wfs_` + 32 random bytes, base64url. Only the SHA-256 is stored; a leaked
// database row can't be replayed against /api/ingest.

const PREFIX = 'wfs_'
const TOKEN_PATTERN = /^wfs_[A-Za-z0-9_-]{43}$/

export function generateToken(): string {
  return PREFIX + randomBytes(32).toString('base64url')
}

export function isWellFormedToken(token: string): boolean {
  return TOKEN_PATTERN.test(token)
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

/** Enough of the token to recognise it in a list, and no more. */
export function tokenPrefix(token: string): string {
  return token.slice(0, PREFIX.length + 4)
}

/** The token from an `Authorization: Bearer …` header, or null. */
export function bearerToken(header: string | null): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header?.trim() ?? '')
  return match ? match[1] : null
}
