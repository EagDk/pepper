'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'

import { getUser } from '@/lib/dal'
import { generateToken, hashToken, tokenPrefix } from '@/lib/ingest/token'
import { createClient } from '@/lib/supabase/server'

export type CreateTokenState =
  | { status: 'idle' }
  | { status: 'created'; label: string; token: string }
  | { status: 'error'; message: string }

const labelSchema = z.string().trim().min(1, 'Give the token a name.').max(64, 'Keep the name under 64 characters.')

export async function createToken(
  _previous: CreateTokenState,
  formData: FormData,
): Promise<CreateTokenState> {
  // Server actions are public endpoints: check the user here, not only on the page.
  const user = await getUser()
  if (!user) return { status: 'error', message: 'Sign in first.' }

  const label = labelSchema.safeParse(formData.get('label') ?? '')
  if (!label.success) return { status: 'error', message: label.error.issues[0].message }

  const token = generateToken()
  const supabase = await createClient()
  const { error } = await supabase.from('wfs_ingest_tokens').insert({
    label: label.data,
    token_hash: hashToken(token),
    token_prefix: tokenPrefix(token),
  })
  if (error) return { status: 'error', message: error.message }

  refresh()
  return { status: 'created', label: label.data, token }
}

export async function revokeToken(formData: FormData) {
  const user = await getUser()
  if (!user) return

  const id = z.uuid().safeParse(formData.get('id'))
  if (!id.success) return

  // RLS limits this to the user's own tokens.
  const supabase = await createClient()
  await supabase
    .from('wfs_ingest_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id.data)
    .is('revoked_at', null)

  refresh()
}
