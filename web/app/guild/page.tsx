import { Suspense } from 'react'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { fetchAll } from '@/lib/data'
import { requireUser } from '@/lib/dal'
import { formatDateTime } from '@/lib/format'
import {
  isMusterRole,
  memberKey,
  readGear,
  readProfessions,
  type MusterProfile,
  type RosterMember,
} from '@/lib/muster'
import { createClient } from '@/lib/supabase/server'
import type { Row } from '@/types/database.types'

import { RosterTable, type ItemSummary } from './roster-table'

export default function GuildPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Guild</h1>
        <p className="text-muted-foreground">
          The roster as your characters last saw it, with the profiles members share through
          Guild-Muster: role, raid ready, attunements, professions and gear. Both addons only read:
          nothing here changes the guild or sends anything to it.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading the roster…</p>}>
        <Rosters />
      </Suspense>
    </div>
  )
}

// Where members are (zone) is saved but never shown or read here.
const MEMBER_COLUMNS =
  'roster_id, position, name, class, level, rank, rank_index, note, officer_note, online, last_online_hours'
type Member = Pick<
  Row<'wfs_guild_members'>,
  | 'roster_id'
  | 'position'
  | 'name'
  | 'class'
  | 'level'
  | 'rank'
  | 'rank_index'
  | 'note'
  | 'officer_note'
  | 'online'
  | 'last_online_hours'
>
type MusterRow = Row<'wfs_muster_members'>
type ItemRow = Pick<Row<'wfs_items'>, 'item_id' | 'name' | 'quality' | 'class_id' | 'subclass_id'>

function toProfile(row: MusterRow): MusterProfile {
  return {
    level: row.level,
    role: isMusterRole(row.role) ? row.role : null,
    flex: isMusterRole(row.flex) ? row.flex : null,
    ready: row.ready,
    isMain: row.is_main,
    mainName: row.main_name,
    attuned: row.attuned,
    verified: row.verified,
    professions: readProfessions(row.professions),
    gear: readGear(row.gear),
    gearAt: row.gear_at,
  }
}

async function Rosters() {
  await requireUser()

  const supabase = await createClient()
  const [rosters, members, characters, musterGuilds, musterMembers, items] = await Promise.all([
    supabase.from('wfs_guild_rosters').select('*').order('guild'),
    fetchAll<Member>((from, to) =>
      supabase.from('wfs_guild_members').select(MEMBER_COLUMNS).order('roster_id').order('position').range(from, to),
    ),
    supabase.from('wfs_characters').select('guid, name'),
    supabase.from('wfs_muster_guilds').select('id, guild, captured_at, member_count'),
    fetchAll<MusterRow>((from, to) =>
      supabase.from('wfs_muster_members').select('*').order('muster_id').order('member_key').range(from, to),
    ),
    // Every item name the player's client has seen: cheaper than looking up each piece of gear.
    fetchAll<ItemRow>((from, to) =>
      supabase.from('wfs_items').select('item_id, name, quality, class_id, subclass_id').order('item_id').range(from, to),
    ),
  ])
  if (rosters.error) return <p className="text-destructive">Could not load your guild: {rosters.error.message}</p>

  if (rosters.data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No roster yet</CardTitle>
          <CardDescription>
            Open the guild window once in game (or wait for the game to load the roster), then
            log out or <code>/reload</code>.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const nameOf = new Map((characters.data ?? []).map((c) => [c.guid, c.name]))
  const loadError = members.error ?? musterGuilds.error?.message ?? musterMembers.error ?? items.error

  return (
    <div className="space-y-6">
      {loadError ? <p className="text-destructive">Could not load everything: {loadError}</p> : null}
      {rosters.data.map((roster) => {
        const list = members.data
          .filter((m) => m.roster_id === roster.id)
          .sort((a, b) => (a.rank_index ?? 99) - (b.rank_index ?? 99) || a.name.localeCompare(b.name))
        const online = list.filter((m) => m.online).length
        const officerNotes = list.some((m) => m.officer_note)
        const seenBy = roster.captured_by ? nameOf.get(roster.captured_by) : undefined

        // Guild-Muster profiles for this guild, matched to the roster as Guild-Muster matches
        // them: by its key, the roster name in lower case. Not by the profile's name, which on
        // Forever can be the first word alone.
        const muster = (musterGuilds.data ?? []).find((g) => g.guild === roster.guild)
        const profiles = new Map(
          musterMembers.data.filter((p) => p.muster_id === muster?.id).map((p) => [p.member_key, toProfile(p)]),
        )
        const rows: RosterMember[] = list.map((m) => ({
          position: m.position,
          name: m.name,
          class: m.class,
          level: m.level,
          rank: m.rank,
          rankIndex: m.rank_index,
          note: m.note,
          officerNote: m.officer_note,
          online: m.online,
          lastOnlineHours: m.last_online_hours,
          muster: profiles.get(memberKey(m.name)) ?? null,
        }))
        const withProfile = rows.filter((r) => r.muster).length

        const gearIds = new Set(rows.flatMap((r) => r.muster?.gear.map((g) => g.id) ?? []))
        const itemSummaries: Record<number, ItemSummary> = {}
        for (const item of items.data) {
          if (!gearIds.has(item.item_id)) continue
          itemSummaries[item.item_id] = {
            name: item.name,
            quality: item.quality,
            classId: item.class_id,
            subclassId: item.subclass_id,
          }
        }

        return (
          <Card key={roster.id}>
            <CardHeader>
              <CardTitle>{roster.guild}</CardTitle>
              <CardDescription>
                {roster.world}
                {roster.region ? ` (${roster.region})` : ''} · {list.length} members, {online} online
                · seen {seenBy ? `by ${seenBy} ` : ''}on {formatDateTime(roster.captured_at)}
              </CardDescription>
              <CardDescription>
                {muster
                  ? `Guild-Muster: ${withProfile} of them share a profile · saved ${formatDateTime(muster.captured_at)}`
                  : 'No Guild-Muster profiles yet: the sync agent sends them once GuildMuster.lua is saved (log out or /reload with Guild-Muster on).'}
              </CardDescription>
              {roster.includes_offline === false ? (
                <p className="text-sm text-muted-foreground">
                  Offline members are missing: tick &ldquo;Show offline members&rdquo; in the guild
                  window, then <code>/reload</code>.
                </p>
              ) : null}
            </CardHeader>
            <CardContent>
              <RosterTable members={rows} officerNotes={officerNotes} hasMuster={withProfile > 0} items={itemSummaries} />
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
