'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'

import { safeNext } from '@/lib/auth-paths'
import { createClient } from '@/lib/supabase/server'

// Email and password: the same account as the Apex Console, whose Supabase project this app
// shares. signInWithPassword never creates a user, and that matters there: any account on
// that project can read the console's data.

export type SignInState = { error?: string; email?: string }

const credentialsSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(1024),
})

export async function signIn(_previous: SignInState, formData: FormData): Promise<SignInState> {
  const email = String(formData.get('email') ?? '').trim()
  const credentials = credentialsSchema.safeParse({ email, password: String(formData.get('password') ?? '') })
  if (!credentials.success) return { error: 'Enter your email and password.', email }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword(credentials.data)
  if (error) {
    // One answer for a wrong password and an unknown address, so the form does not tell
    // anyone which accounts exist.
    const message =
      error.code === 'over_request_rate_limit' || error.status === 429
        ? 'Too many attempts. Wait a few minutes and try again.'
        : 'Wrong email or password.'
    return { error: message, email }
  }

  // Back to the page the proxy sent us here from. Outside any try: redirect() throws.
  redirect(safeNext(String(formData.get('next') ?? '')))
}
