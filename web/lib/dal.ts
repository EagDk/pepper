import 'server-only'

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
