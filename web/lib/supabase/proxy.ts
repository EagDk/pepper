import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

import { authRedirect } from '@/lib/auth-paths'
import type { Database } from '@/types/database.types'

// Refreshes the Supabase session cookie on every request, and sends signed-out visitors to
// /login. Called from proxy.ts. This is the first gate, not the only one: every page and
// server action checks the user again (lib/dal.ts), and RLS checks every row.
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          )
        },
      },
    },
  )

  // Do not run code between createServerClient and getUser(): getUser() is what refreshes an
  // expired session and writes the new cookies. It also asks Supabase Auth whether the
  // session is still valid, unlike getSession().
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const target = authRedirect(request.nextUrl.pathname, request.nextUrl.search, Boolean(user))
  if (target) {
    const redirect = NextResponse.redirect(new URL(target, request.url))
    // Keep whatever getUser() just wrote (a refreshed or a cleared session).
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie))
    return redirect
  }

  return response
}
