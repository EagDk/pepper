import 'server-only'

import { redirect } from 'next/navigation'
import { cache } from 'react'

import { createClient } from '@/lib/supabase/server'

// The data access layer's one auth check. getUser() asks Supabase Auth to validate the
// session; getSession() only decodes the cookie, so it is never used to gate anything.
// React's cache() makes it one call per request however many components ask.
export const getUser = cache(async () => {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user
})

/**
 * The signed-in user, or a redirect to /login. Every page uses this: the proxy already
 * redirects signed-out visitors, and this is the check that holds if the proxy is skipped.
 * Server actions use getUser() and return an error instead.
 */
export async function requireUser() {
  const user = await getUser()
  if (!user) redirect('/login')
  return user
}
