import Link from 'next/link'
import { Suspense } from 'react'

import { RoleSelect } from '@/app/characters/role-select'
import { SignInPrompt } from '@/components/sign-in-prompt'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { getUser } from '@/lib/dal'
import { formatDateTime, formatMoney, formatToken } from '@/lib/format'
import { readInfo } from '@/lib/ingest/schema'
import { createClient } from '@/lib/supabase/server'
import { CHARACTER_ROLES, classTextColor, type CharacterRole } from '@/lib/wow'

export default function HomePage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Your characters</h1>
        <p className="text-muted-foreground">
          As Pepper saved them when you last logged out or reloaded. Mark your main and your bank
          alt: the stockpile counts by them.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading characters…</p>}>
        <Characters />
      </Suspense>
    </div>
  )
}

const asRole = (value: string): CharacterRole =>
  (CHARACTER_ROLES as readonly string[]).includes(value) ? (value as CharacterRole) : 'other'

async function Characters() {
  const user = await getUser()
  if (!user) return <SignInPrompt what="your characters" />

  const supabase = await createClient()
  const [characters, sections] = await Promise.all([
    supabase
      .from('wfs_characters')
      .select('id, name, world, region, role, info, info_captured_at')
      .order('name'),
    supabase.from('wfs_inventory_sections').select('character_id, location, captured_at, money'),
  ])

  if (characters.error) {
    return <p className="text-destructive">Could not load your characters: {characters.error.message}</p>
  }

  if (characters.data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No characters yet</CardTitle>
          <CardDescription>
            Create a{' '}
            <Link href="/tokens" className="underline underline-offset-4">
              sync token
            </Link>
            , start the sync agent with it, then log a character out (or <code>/reload</code>) in
            the game with Pepper enabled.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const sectionsOf = new Map<string, Map<string, { captured_at: string; money: number | null }>>()
  for (const s of sections.data ?? []) {
    const map = sectionsOf.get(s.character_id) ?? new Map()
    map.set(s.location, s)
    sectionsOf.set(s.character_id, map)
  }

  const rows = characters.data
    .map((c) => {
      const info = readInfo(c.info)
      const own = sectionsOf.get(c.id)
      const mailMoney = own?.get('mail')?.money ?? 0
      const times = [c.info_captured_at, ...[...(own?.values() ?? [])].map((s) => s.captured_at)]
        .filter((t): t is string => Boolean(t))
        .sort()
      return { ...c, role: asRole(c.role), info, mailMoney, lastSeen: times.at(-1) ?? null, own }
    })
    .sort((a, b) => CHARACTER_ROLES.indexOf(a.role) - CHARACTER_ROLES.indexOf(b.role) || a.name.localeCompare(b.name))

  const totalGold = rows.reduce((sum, r) => sum + (r.info.money ?? 0) + r.mailMoney, 0)

  return (
    <Card>
      <CardHeader>
        <CardDescription>
          {rows.length} character{rows.length === 1 ? '' : 's'} · {formatMoney(totalGold)} in all,
          counting gold waiting in the mail
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Character</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="text-right">Level</TableHead>
              <TableHead className="text-right">Gold</TableHead>
              <TableHead>Zone</TableHead>
              <TableHead>Guild</TableHead>
              <TableHead>Last saved</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  <Link
                    href={`/characters/${row.id}`}
                    className={`font-medium underline-offset-4 hover:underline ${classTextColor(row.info.class)}`}
                  >
                    {row.name}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {row.info.race ? `${formatToken(row.info.race)} ` : ''}
                    {row.info.class ? formatToken(row.info.class) : ''}
                    {row.info.class || row.info.race ? ' · ' : ''}
                    {row.world}
                    {row.region ? ` (${row.region})` : ''}
                  </div>
                </TableCell>
                <TableCell>
                  <RoleSelect id={row.id} role={row.role} name={row.name} />
                </TableCell>
                <TableCell className="text-right tabular-nums">{row.info.level ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMoney(row.info.money)}
                  {row.mailMoney > 0 ? (
                    <div className="text-xs text-muted-foreground">+ {formatMoney(row.mailMoney)} in mail</div>
                  ) : null}
                </TableCell>
                <TableCell>{row.info.zone ?? '—'}</TableCell>
                <TableCell>
                  {row.info.guild ? (
                    <>
                      {row.info.guild}
                      {row.info.guildRank ? (
                        <span className="text-muted-foreground"> ({row.info.guildRank})</span>
                      ) : null}
                    </>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDateTime(row.lastSeen)}
                  {!row.own?.has('bank') ? <div className="text-xs">Bank not seen yet</div> : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
