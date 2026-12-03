'use server'

import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { getUser } from '@/lib/dal'
import {
  CLASSES,
  EXPERIENCE,
  GROUP_SIZE,
  groupCount,
  IN_GROUP_STATUSES,
  INSTANCES,
  RAID_ROLES,
  RAID_SIZES,
  REGIONS,
  SLOT_STATUSES,
  TIME_ZONES,
  zonedToUtc,
} from '@/lib/raids'
import { createClient } from '@/lib/supabase/server'
import type { Database } from '@/types/database.types'

// The raid planner's writes. Server actions are public endpoints: each checks the user
// itself, validates its input, and writes through RLS as that user. Nothing here uses the
// service role.

export type FormState = { status: 'idle' } | { status: 'error'; message: string } | { status: 'saved'; message: string }
export type InlineResult = { error?: string } | void

const notSignedIn = { status: 'error', message: 'Sign in first.' } as const
const firstIssue = (error: z.ZodError) => error.issues[0]?.message ?? 'That did not look right.'
/** "" from a form field means "none". */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' || v == null ? null : v), schema.nullable())

// ── Raids ────────────────────────────────────────────────────────────────────

const raidSchema = z.object({
  instance: z.enum(INSTANCES, 'Pick a raid.'),
  title: optional(z.string().trim().max(80, 'Keep the title under 80 characters.')),
  startsAt: z.string().min(1, 'Pick a date and time.'),
  zone: z.enum(TIME_ZONES.map((z) => z.id) as [string, ...string[]], 'Pick a time zone.'),
  size: z.coerce.number().refine((n) => (RAID_SIZES as readonly number[]).includes(n), 'Pick 10, 20 or 40.'),
  note: optional(z.string().trim().max(500, 'Keep the note under 500 characters.')),
})

type RaidRow = { instance: string; title: string | null; starts_at: string; size: number; note: string | null }

function readRaid(formData: FormData): { ok: false; error: string } | { ok: true; row: RaidRow } {
  const parsed = raidSchema.safeParse({
    instance: formData.get('instance'),
    title: formData.get('title'),
    startsAt: formData.get('startsAt') ?? '',
    zone: formData.get('zone'),
    size: formData.get('size'),
    note: formData.get('note'),
  })
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const startsAt = zonedToUtc(parsed.data.startsAt, parsed.data.zone)
  if (!startsAt || startsAt.getUTCFullYear() < 2020 || startsAt.getUTCFullYear() > 2100) {
    return { ok: false, error: 'Pick a date and time.' }
  }
  return {
    ok: true,
    row: {
      instance: parsed.data.instance,
      title: parsed.data.title || null,
      starts_at: startsAt.toISOString(),
      size: parsed.data.size,
      note: parsed.data.note || null,
    },
  }
}

export async function createRaid(_previous: FormState, formData: FormData): Promise<FormState> {
  if (!(await getUser())) return notSignedIn
  const raid = readRaid(formData)
  if (!raid.ok) return { status: 'error', message: raid.error }

  const supabase = await createClient()
  const { data, error } = await supabase.from('wfs_raids').insert(raid.row).select('id').single()
  if (error) return { status: 'error', message: error.message }
  redirect(`/raids/${data.id}`)
}

export async function updateRaid(_previous: FormState, formData: FormData): Promise<FormState> {
  if (!(await getUser())) return notSignedIn
  const id = z.uuid().safeParse(formData.get('id'))
  if (!id.success) return { status: 'error', message: 'That raid no longer exists.' }
  const raid = readRaid(formData)
  if (!raid.ok) return { status: 'error', message: raid.error }

  const supabase = await createClient()
  // A smaller raid has fewer groups: unassign anyone left in a group that no longer exists.
  const { error } = await supabase.from('wfs_raids').update(raid.row).eq('id', id.data)
  if (error) return { status: 'error', message: error.message }
  await supabase.from('wfs_raid_slots').update({ group_no: null }).eq('raid_id', id.data).gt('group_no', groupCount(raid.row.size))

  refresh()
  return { status: 'saved', message: 'Saved.' }
}

export async function deleteRaid(formData: FormData) {
  if (!(await getUser())) return
  const id = z.uuid().safeParse(formData.get('id'))
  if (!id.success) return
  const supabase = await createClient()
  await supabase.from('wfs_raids').delete().eq('id', id.data)
  redirect('/raids')
}

// ── Who goes ─────────────────────────────────────────────────────────────────

export async function addToRaid(formData: FormData) {
  if (!(await getUser())) return
  const raidId = z.uuid().safeParse(formData.get('raidId'))
  const raiderIds = z.array(z.uuid()).max(200).safeParse(formData.getAll('raiderId'))
  if (!raidId.success || !raiderIds.success || raiderIds.data.length === 0) return

  const supabase = await createClient()
  // Each starts in their usual role.
  const { data: raiders } = await supabase.from('wfs_raiders').select('id, role').in('id', raiderIds.data)
  const rows = (raiders ?? []).map((r) => ({ raid_id: raidId.data, raider_id: r.id, role: r.role }))
  if (rows.length > 0) {
    await supabase.from('wfs_raid_slots').upsert(rows, { onConflict: 'raid_id,raider_id', ignoreDuplicates: true })
  }
  refresh()
}

const slotChange = z.discriminatedUnion('field', [
  z.object({ field: z.literal('status'), value: z.enum(SLOT_STATUSES) }),
  z.object({ field: z.literal('role'), value: optional(z.enum(RAID_ROLES)) }),
  z.object({ field: z.literal('group'), value: optional(z.coerce.number().int().min(1).max(8)) }),
])

export async function updateSlot(formData: FormData): Promise<InlineResult> {
  if (!(await getUser())) return { error: 'Sign in first.' }
  const raidId = z.uuid().safeParse(formData.get('raidId'))
  const raiderId = z.uuid().safeParse(formData.get('raiderId'))
  const field = String(formData.get('field') ?? '')
  const change = slotChange.safeParse({ field, value: formData.get(field) })
  if (!raidId.success || !raiderId.success || !change.success) return { error: 'That change did not look right.' }

  const supabase = await createClient()
  const where = { raid_id: raidId.data, raider_id: raiderId.data }

  if (change.data.field === 'status') {
    const status = change.data.value
    // Bench and absent hold no group spot.
    const patch = IN_GROUP_STATUSES.includes(status) ? { status } : { status, group_no: null }
    const { error } = await supabase.from('wfs_raid_slots').update(patch).match(where)
    if (error) return { error: error.message }
  }

  if (change.data.field === 'role') {
    const { error } = await supabase.from('wfs_raid_slots').update({ role: change.data.value }).match(where)
    if (error) return { error: error.message }
  }

  if (change.data.field === 'group') {
    const group = change.data.value
    if (group != null) {
      const [{ data: raid }, { data: slot }, { count }] = await Promise.all([
        supabase.from('wfs_raids').select('size').eq('id', raidId.data).maybeSingle(),
        supabase.from('wfs_raid_slots').select('status').match(where).maybeSingle(),
        supabase
          .from('wfs_raid_slots')
          .select('raider_id', { count: 'exact', head: true })
          .eq('raid_id', raidId.data)
          .eq('group_no', group)
          .neq('raider_id', raiderId.data),
      ])
      if (!raid || !slot) return { error: 'That raid or raider is gone.' }
      if (group > groupCount(raid.size)) return { error: `A ${raid.size}-player raid has ${groupCount(raid.size)} groups.` }
      if (!(IN_GROUP_STATUSES as readonly string[]).includes(slot.status)) {
        return { error: 'Only confirmed or tentative raiders go in a group.' }
      }
      if ((count ?? 0) >= GROUP_SIZE) return { error: `Group ${group} is full.` }
    }
    const { error } = await supabase.from('wfs_raid_slots').update({ group_no: group }).match(where)
    if (error) return { error: error.message }
  }

  refresh()
}

export async function removeFromRaid(formData: FormData) {
  if (!(await getUser())) return
  const raidId = z.uuid().safeParse(formData.get('raidId'))
  const raiderId = z.uuid().safeParse(formData.get('raiderId'))
  if (!raidId.success || !raiderId.success) return
  const supabase = await createClient()
  await supabase.from('wfs_raid_slots').delete().match({ raid_id: raidId.data, raider_id: raiderId.data })
  refresh()
}

// ── Raiders ──────────────────────────────────────────────────────────────────

const raiderSchema = z.object({
  name: z.string().trim().min(1, 'Give a name.').max(64, 'Keep the name under 64 characters.'),
  class: optional(z.enum(CLASSES)),
  region: optional(z.enum(REGIONS)),
  experience: optional(z.enum(EXPERIENCE)),
  role: optional(z.enum(RAID_ROLES)),
  note: optional(z.string().trim().max(200, 'Keep the note under 200 characters.')),
})

export async function createRaider(_previous: FormState, formData: FormData): Promise<FormState> {
  if (!(await getUser())) return notSignedIn
  const parsed = raiderSchema.safeParse(Object.fromEntries(['name', 'class', 'region', 'experience', 'role', 'note'].map((k) => [k, formData.get(k)])))
  if (!parsed.success) return { status: 'error', message: firstIssue(parsed.error) }

  const supabase = await createClient()
  const { error } = await supabase.from('wfs_raiders').insert({ ...parsed.data, note: parsed.data.note || null })
  if (error) {
    return { status: 'error', message: error.code === '23505' ? `${parsed.data.name} is already a raider.` : error.message }
  }
  refresh()
  return { status: 'saved', message: `Added ${parsed.data.name}.` }
}

const raiderChange = z.discriminatedUnion('field', [
  z.object({ field: z.literal('class'), value: optional(z.enum(CLASSES)) }),
  z.object({ field: z.literal('region'), value: optional(z.enum(REGIONS)) }),
  z.object({ field: z.literal('experience'), value: optional(z.enum(EXPERIENCE)) }),
  z.object({ field: z.literal('role'), value: optional(z.enum(RAID_ROLES)) }),
  z.object({ field: z.literal('note'), value: optional(z.string().trim().max(200, 'Keep the note under 200 characters.')) }),
])

export async function updateRaider(formData: FormData): Promise<InlineResult> {
  if (!(await getUser())) return { error: 'Sign in first.' }
  const id = z.uuid().safeParse(formData.get('id'))
  const field = String(formData.get('field') ?? '')
  const change = raiderChange.safeParse({ field, value: formData.get(field) })
  if (!id.success) return { error: 'That raider no longer exists.' }
  if (!change.success) return { error: firstIssue(change.error) }

  const c = change.data
  const patch: Database['public']['Tables']['wfs_raiders']['Update'] =
    c.field === 'class' ? { class: c.value } :
    c.field === 'region' ? { region: c.value } :
    c.field === 'experience' ? { experience: c.value } :
    c.field === 'role' ? { role: c.value } :
    { note: c.value || null }

  const supabase = await createClient()
  const { error } = await supabase.from('wfs_raiders').update(patch).eq('id', id.data)
  if (error) return { error: error.message }
  refresh()
}

export async function deleteRaider(formData: FormData) {
  if (!(await getUser())) return
  const id = z.uuid().safeParse(formData.get('id'))
  if (!id.success) return
  const supabase = await createClient()
  await supabase.from('wfs_raiders').delete().eq('id', id.data)
  refresh()
}

/** Adds roster members at or above a level as raiders. Existing raiders keep their tags. */
export async function importRaiders(formData: FormData) {
  if (!(await getUser())) return
  const rosterId = z.uuid().safeParse(formData.get('rosterId'))
  const minLevel = z.coerce.number().int().min(1).max(200).safeParse(formData.get('minLevel'))
  if (!rosterId.success || !minLevel.success) return

  const supabase = await createClient()
  const { data: members } = await supabase
    .from('wfs_guild_members')
    .select('name, class')
    .eq('roster_id', rosterId.data)
    .gte('level', minLevel.data)
    .limit(1000)
  const rows = (members ?? []).map((m) => ({
    name: m.name,
    class: (CLASSES as readonly string[]).includes(m.class ?? '') ? m.class : null,
  }))
  if (rows.length > 0) {
    await supabase.from('wfs_raiders').upsert(rows, { onConflict: 'user_id,name', ignoreDuplicates: true })
  }
  refresh()
}
