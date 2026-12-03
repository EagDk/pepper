import type { EmailOtpType } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'
import type { NextRequest } from 'next/server'

import { createClient } from '@/lib/supabase/server'

// Where a sign-in email lands. Handles both link styles Supabase can send:
//   ?code=…                    PKCE (the default template), same browser only
//   ?token_hash=…&type=email   a template pointing here directly, works on any device

/** Only same-site paths, so the link can't be turned into an open redirect. */
function safeNext(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/'
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const code = params.get('code')
  const tokenHash = params.get('token_hash')
  const type = params.get('type') as EmailOtpType | null
  const next = safeNext(params.get('next'))

  const supabase = await createClient()
  let ok = false
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error
  } else if (tokenHash && type) {
    ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error
  }

  redirect(ok ? next : '/login?error=link')
}
