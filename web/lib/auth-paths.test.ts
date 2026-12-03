import { describe, expect, it } from 'vitest'

import { authRedirect, isPublicPath, safeNext } from './auth-paths'

describe('authRedirect', () => {
  it('sends a signed-out visitor to sign in, remembering the page', () => {
    expect(authRedirect('/', '', false)).toBe('/login')
    expect(authRedirect('/stockpile', '?spec=tank', false)).toBe('/login?next=%2Fstockpile%3Fspec%3Dtank')
    expect(authRedirect('/raids/abc', '', false)).toBe('/login?next=%2Fraids%2Fabc')
  })

  it('lets anyone sign in and finish signing in', () => {
    expect(authRedirect('/login', '', false)).toBeNull()
    expect(authRedirect('/auth/callback', '?code=x', false)).toBeNull()
  })

  it('does not treat look-alike paths as public', () => {
    expect(isPublicPath('/login-help')).toBe(false)
    expect(isPublicPath('/authors')).toBe(false)
  })

  it('lets a signed-in user through, and skips the login page', () => {
    expect(authRedirect('/stockpile', '', true)).toBeNull()
    expect(authRedirect('/login', '', true)).toBe('/')
  })
})

describe('safeNext', () => {
  it('keeps same-site paths only', () => {
    expect(safeNext('/stockpile?spec=tank')).toBe('/stockpile?spec=tank')
    expect(safeNext('//evil.example')).toBe('/')
    expect(safeNext('/\\evil.example')).toBe('/')
    expect(safeNext('https://evil.example')).toBe('/')
    expect(safeNext(null)).toBe('/')
  })
})
