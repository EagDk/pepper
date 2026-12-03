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
import { fetchAll } from '@/lib/data'
import { requireUser } from '@/lib/dal'
import {
  composition,
  formatInZone,
  formatTimeInZone,
  HOME_ZONE,
  INSTANCE_INFO,
  INSTANCES,
  oneOf,
  RAID_ROLES,
  requestTime,
  SLOT_STATUSES,
  splitByTime,
  TIME_ZONES,
} from '@/lib/raids'
import { createClient } from '@/lib/supabase/server'

import { createRaid } from './actions'
import { RaidForm } from './raid-form'

export default function RaidsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Raids</h1>
          <p className="text-muted-foreground">
            Plan who goes, in what role and group. Times show for Copenhagen and for the US
            raiders.
          </p>
        </div>
        <Link href="/raids/raiders" className="text-sm underline underline-offset-4">
          Raiders →
        </Link>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading raids…</p>}>
        <Raids />
      </Suspense>
    </div>
  )
}

async function Raids() {
  await requireUser()
  const supabase = await createClient()
  const [raids, slots] = await Promise.all([
    supabase.from('wfs_raids').select('id, instance, title, starts_at, size').order('starts_at'),
    fetchAll<{ raid_id: string; status: string; role: string | null }>((from, to) =>
      supabase.from('wfs_raid_slots').select('raid_id, raider_id, status, role').order('raid_id').order('raider_id').range(from, to),
    ),
  ])
  if (raids.error) return <p className="text-destructive">Could not load your raids: {raids.error.message}</p>

  // After the session read, so the clock is read at request time, not build time.
  const { upcoming, past } = splitByTime(raids.data, requestTime())

  const rows = (list: typeof raids.data) =>
    list.map((raid) => {
      const facts = slots.data
        .filter((s) => s.raid_id === raid.id)
        .map((s) => ({
          status: oneOf(SLOT_STATUSES, s.status) ?? 'confirmed',
          role: oneOf(RAID_ROLES, s.role),
          experience: null,
          region: null,
          groupNo: null,
        }))
      const c = composition(facts, raid.size)
      const instance = oneOf(INSTANCES, raid.instance) ?? 'other'
      return (
        <TableRow key={raid.id}>
          <TableCell>
            <Link href={`/raids/${raid.id}`} className="font-medium underline-offset-4 hover:underline">
              {raid.title ?? INSTANCE_INFO[instance].name}
            </Link>
            {raid.title ? <div className="text-xs text-muted-foreground">{INSTANCE_INFO[instance].name}</div> : null}
          </TableCell>
          <TableCell>
            {formatInZone(raid.starts_at, HOME_ZONE)}
            <div className="text-xs text-muted-foreground">
              {TIME_ZONES.filter((z) => z.id !== HOME_ZONE)
                .map((z) => `${formatTimeInZone(raid.starts_at, z.id)} ${z.label}`)
                .join(' · ')}
            </div>
          </TableCell>
          <TableCell className="text-right tabular-nums">
            {c.statuses.confirmed}/{raid.size}
            {c.statuses.tentative ? <div className="text-xs text-muted-foreground">+{c.statuses.tentative} tentative</div> : null}
          </TableCell>
          <TableCell className="text-sm text-muted-foreground tabular-nums">
            {c.roles.tank} tanks · {c.roles.healer} healers · {c.roles.melee + c.roles.ranged} dps
          </TableCell>
        </TableRow>
      )
    })

  const table = (list: typeof raids.data) => (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Raid</TableHead>
          <TableHead>Starts</TableHead>
          <TableHead className="text-right">Confirmed</TableHead>
          <TableHead>Roles</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>{rows(list)}</TableBody>
    </Table>
  )

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Coming up</CardTitle>
        </CardHeader>
        <CardContent>
          {upcoming.length > 0 ? table(upcoming) : <p className="text-sm text-muted-foreground">Nothing planned yet.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Plan a raid</CardTitle>
          <CardDescription>The size follows the raid; change it for a smaller run.</CardDescription>
        </CardHeader>
        <CardContent>
          <RaidForm action={createRaid} />
        </CardContent>
      </Card>

      {past.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Past</CardTitle>
            <CardDescription>The last {past.length}.</CardDescription>
          </CardHeader>
          <CardContent>{table(past)}</CardContent>
        </Card>
      ) : null}
    </div>
  )
}
