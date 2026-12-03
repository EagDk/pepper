import 'server-only'

import { createServerClient } from '@supabase/ssr'
import { io } from 'next/cache'
import { cookies } from 'next/headers'

import type { Database } from '@/types/database.types'

// Server client — for server components, route handlers and server actions. Acts as the
// signed-in user, so RLS applies.
export async function createClient() {
  const cookieStore = await cookies()
  // Partial prefetching prerenders with the real cookies, so the session is there, and
  // supabase-js reads the clock (Date.now()) to check its expiry on every call. A clock read
  // during a prerender is an error (blocking-prerender-current-time). io() ends the
  // prerender here; in actions and route handlers it resolves at once.
  await io()

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            )
          } catch {
            // Called from a server component, which can't set cookies. Safe to ignore:
            // proxy.ts refreshes the session on every request.
          }
        },
      },
    },
  )
}
