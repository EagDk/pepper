'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'

import { getUser } from '@/lib/dal'
import { parseItemRef } from '@/lib/item-ref'
import { createClient } from '@/lib/supabase/server'
import { SPEC_LABELS, SPECS } from '@/lib/wow'

export type TargetState =
  | { status: 'idle' }
  | { status: 'saved'; message: string }
  | { status: 'error'; message: string }

const targetSchema = z.object({
  item: z.string().trim().min(1, 'Pick an item.'),
  spec: z.enum(SPECS, 'Pick a spec.'),
  target: z.coerce
    .number('Give a number.')
    .int('Give a whole number.')
    .min(1, 'Aim for at least 1.')
    .max(100_000, 'That is more than any bank holds.'),
  note: z.string().trim().max(200, 'Keep the note under 200 characters.'),
})

/** Add a target, or change the one for the same item and spec. */
export async function saveTarget(_previous: TargetState, formData: FormData): Promise<TargetState> {
  // Server actions are public endpoints: check the user here, not only on the page.
  const user = await getUser()
  if (!user) return { status: 'error', message: 'Sign in first.' }

  const parsed = targetSchema.safeParse({
    item: formData.get('item') ?? '',
    spec: formData.get('spec'),
    target: formData.get('target'),
    note: formData.get('note') ?? '',
  })
  if (!parsed.success) return { status: 'error', message: parsed.error.issues[0].message }

  const itemId = parseItemRef(parsed.data.item)
  if (!itemId) {
    return { status: 'error', message: 'Pick an item from the list, or give its id (like 13444) or Wowhead link.' }
  }

  const supabase = await createClient()
  const { error } = await supabase.from('wfs_restock_targets').upsert(
    {
      item_id: itemId,
      role: parsed.data.spec,
      target: parsed.data.target,
      note: parsed.data.note || null,
    },
    { onConflict: 'user_id,item_id,role' },
  )
  if (error) return { status: 'error', message: error.message }

  refresh()
  return { status: 'saved', message: `Saved: ${parsed.data.target} for ${SPEC_LABELS[parsed.data.spec]}.` }
}

export async function deleteTarget(formData: FormData) {
  const user = await getUser()
  if (!user) return

  const id = z.uuid().safeParse(formData.get('id'))
  if (!id.success) return

  // RLS limits this to the user's own targets.
  const supabase = await createClient()
  await supabase.from('wfs_restock_targets').delete().eq('id', id.data)

  refresh()
}
