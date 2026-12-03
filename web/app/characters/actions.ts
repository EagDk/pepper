'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'

import { getUser } from '@/lib/dal'
import { createClient } from '@/lib/supabase/server'
import { CHARACTER_ROLES } from '@/lib/wow'

const roleSchema = z.object({ id: z.uuid(), role: z.enum(CHARACTER_ROLES) })

/** Label a character Main, Bank alt or Other: the stockpile splits by it. */
export async function setCharacterRole(formData: FormData) {
  // Server actions are public endpoints: check the user here, not only on the page.
  const user = await getUser()
  if (!user) return

  const parsed = roleSchema.safeParse({ id: formData.get('id'), role: formData.get('role') })
  if (!parsed.success) return

  // RLS limits this to the user's own characters; the column grant to `role` alone.
  const supabase = await createClient()
  await supabase.from('wfs_characters').update({ role: parsed.data.role }).eq('id', parsed.data.id)

  refresh()
}
