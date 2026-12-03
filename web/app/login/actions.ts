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

/** Auth error codes meaning "no such user, and none was created". */
const NO_ACCOUNT = new Set(['otp_disabled', 'signup_disabled', 'user_not_found'])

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

  // Never create a user. This app shares the Apex Console's Supabase project, where any
  // signed-in user can read the console's data: only existing accounts may sign in here.
  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithOtp({
    email: email.data,
    options: { emailRedirectTo: await callbackUrl(), shouldCreateUser: false },
  })
  // An address without an account gets the same answer as one with, so the form does not
  // tell anyone which accounts exist. Nothing is sent to it.
  if (error && !NO_ACCOUNT.has(error.code ?? '')) {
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
