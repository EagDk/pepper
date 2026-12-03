import { Suspense } from 'react'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { fetchAll } from '@/lib/data'
import { requireUser } from '@/lib/dal'
import { formatDateTime, formatHoursAgo, formatToken } from '@/lib/format'
import { createClient } from '@/lib/supabase/server'
import type { Row } from '@/types/database.types'
import { classTextColor } from '@/lib/wow'

export default function GuildPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Guild</h1>
        <p className="text-muted-foreground">
          The roster as your characters last saw it. Pepper only reads it: it never changes ranks
          or notes, and sends nothing to the guild.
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

async function Rosters() {
  await requireUser()

  const supabase = await createClient()
  const [rosters, members, characters] = await Promise.all([
    supabase.from('wfs_guild_rosters').select('*').order('guild'),
    fetchAll<Member>((from, to) =>
      supabase.from('wfs_guild_members').select(MEMBER_COLUMNS).order('roster_id').order('position').range(from, to),
    ),
    supabase.from('wfs_characters').select('guid, name'),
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

  return (
    <div className="space-y-6">
      {members.error ? <p className="text-destructive">Could not load every member: {members.error}</p> : null}
      {rosters.data.map((roster) => {
        const list = members.data
          .filter((m) => m.roster_id === roster.id)
          .sort((a, b) => (a.rank_index ?? 99) - (b.rank_index ?? 99) || a.name.localeCompare(b.name))
        const online = list.filter((m) => m.online).length
        const officerNotes = list.some((m) => m.officer_note)
        const seenBy = roster.captured_by ? nameOf.get(roster.captured_by) : undefined

        return (
          <Card key={roster.id}>
            <CardHeader>
              <CardTitle>{roster.guild}</CardTitle>
              <CardDescription>
                {roster.world}
                {roster.region ? ` (${roster.region})` : ''} · {list.length} members, {online} online
                · seen {seenBy ? `by ${seenBy} ` : ''}on {formatDateTime(roster.captured_at)}
              </CardDescription>
              {roster.includes_offline === false ? (
                <p className="text-sm text-muted-foreground">
                  Offline members are missing: tick &ldquo;Show offline members&rdquo; in the guild
                  window, then <code>/reload</code>.
                </p>
              ) : null}
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead className="text-right">Level</TableHead>
                    <TableHead>Rank</TableHead>
                    <TableHead>Note</TableHead>
                    {officerNotes ? <TableHead>Officer note</TableHead> : null}
                    <TableHead>Last online</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.map((m) => (
                    <TableRow key={m.position}>
                      <TableCell>
                        <span className={`font-medium ${classTextColor(m.class)}`}>{m.name}</span>
                        {m.class ? (
                          <span className="text-xs text-muted-foreground"> {formatToken(m.class)}</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{m.level ?? '—'}</TableCell>
                      <TableCell>{m.rank ?? '—'}</TableCell>
                      <TableCell>{m.note ?? ''}</TableCell>
                      {officerNotes ? <TableCell>{m.officer_note ?? ''}</TableCell> : null}
                      <TableCell>
                        {m.online ? (
                          <Badge variant="secondary">Online</Badge>
                        ) : (
                          <span className="text-muted-foreground">{formatHoursAgo(m.last_online_hours)}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
