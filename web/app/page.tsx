import Link from 'next/link'
import { Suspense } from 'react'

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
import { snapshotDataSchema, type SnapshotData } from '@/lib/ingest/schema'
import { createClient } from '@/lib/supabase/server'
import { classTextColor } from '@/lib/wow'

export default function HomePage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Your characters</h1>
        <p className="text-muted-foreground">
          The latest snapshot of each character, as the addon saved it when you last logged out or
          reloaded.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading characters…</p>}>
        <Characters />
      </Suspense>
    </div>
  )
}

/** A stored snapshot's data, read defensively: rows written by an older contract still render. */
function readData(value: unknown): SnapshotData {
  const parsed = snapshotDataSchema.safeParse(value)
  return parsed.success ? parsed.data : {}
}

async function Characters() {
  const user = await getUser()
  if (!user) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Sign in to see your characters</CardTitle>
          <CardDescription>
            <Link href="/login" className="underline underline-offset-4">
              Sign in with your email
            </Link>
            , then create a sync token for the agent on your PC.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const supabase = await createClient()
  const { data: characters, error } = await supabase
    .from('wfs_characters')
    .select('realm, name, captured_at, data')
    .order('realm')
    .order('name')

  if (error) {
    return <p className="text-destructive">Could not load your characters: {error.message}</p>
  }

  if (!characters || characters.length === 0) {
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
            the game.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  return (
    <Card>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Character</TableHead>
              <TableHead className="text-right">Level</TableHead>
              <TableHead>Class</TableHead>
              <TableHead className="text-right">Gold</TableHead>
              <TableHead>Zone</TableHead>
              <TableHead>Guild</TableHead>
              <TableHead>Snapshot</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {characters.map((row) => {
              const data = readData(row.data)
              return (
                <TableRow key={`${row.realm}/${row.name}`}>
                  <TableCell>
                    <span className={`font-medium ${classTextColor(data.class)}`}>{row.name}</span>
                    <span className="text-muted-foreground"> · {row.realm}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{data.level ?? '—'}</TableCell>
                  <TableCell>
                    {data.race ? `${formatToken(data.race)} ` : ''}
                    {formatToken(data.class)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(data.money)}
                  </TableCell>
                  <TableCell>{data.zone ?? '—'}</TableCell>
                  <TableCell>
                    {data.guild ? (
                      <>
                        {data.guild}
                        {data.guildRank ? (
                          <span className="text-muted-foreground"> ({data.guildRank})</span>
                        ) : null}
                      </>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDateTime(row.captured_at)}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
