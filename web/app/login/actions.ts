'use server'

import { cookies, headers } from 'next/headers'
import { z } from 'zod'

import { NEXT_COOKIE, safeNext } from '@/lib/auth-paths'
import { createClient } from '@/lib/supabase/server'

export type MagicLinkState =
  | { status: 'idle' }
  | { status: 'sent'; email: string }
  | { status: 'error'; message: string }

const emailSchema = z.email().max(254)

/** Where the emailed link should land: this site's /auth/callback. */
async function callbackUrl() {
  const origin = (await headers()).get('origin') ?? process.env.NEXT_PUBLIC_SITE_URL
  return new URL('/auth/callback', origin ?? 'http://localhost:3000').toString()
}

export async function sendMagicLink(
  _previous: MagicLinkState,
  formData: FormData,
): Promise<MagicLinkState> {
  const email = emailSchema.safeParse(String(formData.get('email') ?? '').trim())
  if (!email.success) {
    return { status: 'error', message: 'That does not look like an email address.' }
  }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithOtp({
    email: email.data,
    options: { emailRedirectTo: await callbackUrl() },
  })
  if (error) {
    return { status: 'error', message: error.message }
  }

  // Where to go once signed in. Not in the link itself: Supabase only redirects to exact,
  // allow-listed URLs. The link must be opened in this browser anyway (PKCE).
  const next = safeNext(String(formData.get('next') ?? ''))
  const jar = await cookies()
  if (next === '/') jar.delete(NEXT_COOKIE)
  else jar.set(NEXT_COOKIE, next, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 })

  return { status: 'sent', email: email.data }
}
