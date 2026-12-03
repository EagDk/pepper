import type { EmailOtpType } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import type { NextRequest } from 'next/server'

import { NEXT_COOKIE, safeNext } from '@/lib/auth-paths'
import { createClient } from '@/lib/supabase/server'

// Where a sign-in email lands. Handles both link styles Supabase can send:
//   ?code=…                    PKCE (the default template), same browser only
//   ?token_hash=…&type=email   a template pointing here directly, works on any device


export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const code = params.get('code')
  const tokenHash = params.get('token_hash')
  const type = params.get('type') as EmailOtpType | null
  // `next`: a template's own parameter, else the page the login form remembered.
  const jar = await cookies()
  const next = safeNext(params.get('next') ?? jar.get(NEXT_COOKIE)?.value)

  const supabase = await createClient()
  let ok = false
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error
  } else if (tokenHash && type) {
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error
  }

  if (ok) jar.delete(NEXT_COOKIE)
  redirect(ok ? next : '/login?error=link')
}
