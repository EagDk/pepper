'use server'

import { headers } from 'next/headers'
import { z } from 'zod'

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
  return { status: 'sent', email: email.data }
}
