import Link from 'next/link'
import { Suspense } from 'react'
import { z } from 'zod'

import { AutoSelect, type Option } from '@/components/auto-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import { formatHoursAgo } from '@/lib/format'
import {
  composition,
  EXPERIENCE,
  EXPERIENCE_LABELS,
  formatInZone,
  groupLoad,
  GROUP_SIZE,
  HOME_ZONE,
  IN_GROUP_STATUSES,
  INSTANCE_INFO,
  INSTANCES,
  oneOf,
  RAID_ROLE_LABELS,
  RAID_ROLES,
  REGIONS,
  SLOT_STATUS_LABELS,
  SLOT_STATUSES,
  TIME_ZONES,
  utcToZonedInput,
  type Experience,
  type RaidRole,
  type Region,
  type SlotStatus,
} from '@/lib/raids'
import { createClient } from '@/lib/supabase/server'
import { classTextColor } from '@/lib/wow'

import { addToRaid, deleteRaid, removeFromRaid, updateRaid, updateSlot } from '../actions'
import { RaidForm } from '../raid-form'

export default function RaidPage({ params }: PageProps<'/raids/[id]'>) {
  return (
    <div className="space-y-6">
      <Link href="/raids" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← All raids
      </Link>
      <Suspense fallback={<p className="text-muted-foreground">Loading the raid…</p>}>
        {params.then(({ id }) => (
          <RaidDetail id={id} />
        ))}
      </Suspense>
    </div>
  )
}

interface Raider {
  id: string
  name: string
  class: string | null
  region: Region | null
  experience: Experience | null
  role: RaidRole | null
}

interface Seat extends Raider {
  status: SlotStatus
  slotRole: RaidRole | null
  groupNo: number | null
}

type Seen = { level: number | null; online: boolean; last_online_hours: number | null }

const STATUS_ORDER = Object.fromEntries(SLOT_STATUSES.map((s, i) => [s, i])) as Record<SlotStatus, number>
const ROLE_ORDER = (r: RaidRole | null) => (r ? RAID_ROLES.indexOf(r) : RAID_ROLES.length)

async function RaidDetail({ id }: { id: string }) {
  await requireUser()
  const missing = <p className="text-muted-foreground">There is no such raid on your account.</p>
  if (!z.uuid().safeParse(id).success) return missing

  const supabase = await createClient()
  const { data: raid, error } = await supabase
    .from('wfs_raids')
    .select('id, instance, title, starts_at, size, note')
    .eq('id', id)
    .maybeSingle()
  if (error) return <p className="text-destructive">Could not load the raid: {error.message}</p>
  if (!raid) return missing

  const [slots, raiders, members] = await Promise.all([
    supabase.from('wfs_raid_slots').select('raider_id, status, role, group_no').eq('raid_id', id),
    fetchAll<{ id: string; name: string; class: string | null; region: string | null; experience: string | null; role: string | null }>(
      (from, to) => supabase.from('wfs_raiders').select('id, name, class, region, experience, role').order('name').range(from, to),
    ),
    fetchAll<Seen & { name: string }>((from, to) =>
      supabase.from('wfs_guild_members').select('name, level, online, last_online_hours').order('roster_id').order('position').range(from, to),
    ),
  ])

  const seen = new Map<string, Seen>()
  for (const m of members.data) if (!seen.has(m.name)) seen.set(m.name, m)

  const everyone: Raider[] = raiders.data.map((r) => ({
    id: r.id,
    name: r.name,
    class: r.class,
    region: oneOf(REGIONS, r.region),
    experience: oneOf(EXPERIENCE, r.experience),
    role: oneOf(RAID_ROLES, r.role),
  }))
  const byId = new Map(everyone.map((r) => [r.id, r]))
  const seats: Seat[] = (slots.data ?? [])
    .flatMap((s) => {
      const raider = byId.get(s.raider_id)
      return raider
        ? [{ ...raider, status: oneOf(SLOT_STATUSES, s.status) ?? 'confirmed', slotRole: oneOf(RAID_ROLES, s.role), groupNo: s.group_no }]
        : []
    })
    .sort(
      (a, b) =>
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
        ROLE_ORDER(a.slotRole) - ROLE_ORDER(b.slotRole) ||
        a.name.localeCompare(b.name),
    )
  const notIn = everyone.filter((r) => !seats.some((s) => s.id === r.id))

  const instance = oneOf(INSTANCES, raid.instance) ?? 'other'
  const facts = seats.map((s) => ({ status: s.status, role: s.slotRole, experience: s.experience, region: s.region, groupNo: s.groupNo }))
  const c = composition(facts, raid.size)
  const load = groupLoad(facts, raid.size)

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{raid.title ?? INSTANCE_INFO[instance].name}</h1>
        <p className="text-muted-foreground">
          {raid.title ? `${INSTANCE_INFO[instance].name} · ` : ''}
          {raid.size} players
        </p>
        <ul className="flex flex-wrap gap-x-4 text-sm">
          {TIME_ZONES.map((zone) => (
            <li key={zone.id}>
              <span className="text-muted-foreground">{zone.label}:</span> {formatInZone(raid.starts_at, zone.id)}
            </li>
          ))}
        </ul>
        {raid.note ? <p className="text-sm">{raid.note}</p> : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            {c.statuses.confirmed} of {raid.size} confirmed
          </CardTitle>
          <CardDescription>
            {c.over > 0 ? `${c.over} more than fit. ` : c.open > 0 ? `${c.open} open. ` : 'Full. '}
            {c.statuses.tentative} tentative, {c.statuses.bench} on the bench, {c.statuses.absent} absent.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-3">
          <Counts
            title="Roles"
            items={[...RAID_ROLES.map((r) => [RAID_ROLE_LABELS[r], c.roles[r]] as const), ['No role', c.roles.unset] as const]}
          />
          <Counts title="From" items={[['EU', c.regions.EU], ['US', c.regions.US], ['Not set', c.regions.unset]]} />
          <Counts
            title="Experience"
            items={[...EXPERIENCE.map((e) => [EXPERIENCE_LABELS[e], c.experience[e]] as const), ['Not tagged', c.experience.unset] as const]}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Groups</CardTitle>
          <CardDescription>
            {GROUP_SIZE} to a group. Pick a group for each raider in the list below.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {load.map((count, index) => (
            <div key={index} className="rounded-lg border p-3">
              <div className="mb-1 flex justify-between text-sm font-medium">
                <span>Group {index + 1}</span>
                <span className="text-muted-foreground tabular-nums">
                  {count}/{GROUP_SIZE}
                </span>
              </div>
              <ul className="space-y-0.5 text-sm">
                {seats
                  .filter((s) => s.groupNo === index + 1)
                  .map((s) => (
                    <li key={s.id} className="flex justify-between gap-2">
                      <span className={classTextColor(s.class)}>{s.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {s.slotRole ? RAID_ROLE_LABELS[s.slotRole] : ''}
                        {s.status === 'tentative' ? ' ?' : ''}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Signed up</CardTitle>
          <CardDescription>Changes save as you make them.</CardDescription>
        </CardHeader>
        <CardContent>
          {seats.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody yet. Add raiders below.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Raider</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Group</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {seats.map((s) => {
                  const fields = { raidId: raid.id, raiderId: s.id }
                  const groupOptions: Option[] = [
                    { value: '', label: '—' },
                    ...load.map((count, i) => ({
                      value: String(i + 1),
                      label: `Group ${i + 1}`,
                      disabled: count >= GROUP_SIZE && s.groupNo !== i + 1,
                    })),
                  ]
                  return (
                    <TableRow key={s.id}>
                      <TableCell>
                        <span className={`font-medium ${classTextColor(s.class)}`}>{s.name}</span>
                        <RaiderFacts raider={s} seen={seen.get(s.name)} />
                      </TableCell>
                      <TableCell>
                        <AutoSelect
                          action={updateSlot}
                          fields={fields}
                          name="role"
                          value={s.slotRole ?? ''}
                          label={`Role of ${s.name}`}
                          options={[{ value: '', label: '—' }, ...RAID_ROLES.map((r) => ({ value: r, label: RAID_ROLE_LABELS[r] }))]}
                        />
                      </TableCell>
                      <TableCell>
                        <AutoSelect
                          action={updateSlot}
                          fields={fields}
                          name="status"
                          value={s.status}
                          label={`Status of ${s.name}`}
                          options={SLOT_STATUSES.map((st) => ({ value: st, label: SLOT_STATUS_LABELS[st] }))}
                        />
                      </TableCell>
                      <TableCell>
                        {IN_GROUP_STATUSES.includes(s.status) ? (
                          <AutoSelect
                            action={updateSlot}
                            fields={fields}
                            name="group"
                            value={s.groupNo ? String(s.groupNo) : ''}
                            label={`Group of ${s.name}`}
                            options={groupOptions}
                          />
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <form action={removeFromRaid}>
                          <input type="hidden" name="raidId" value={raid.id} />
                          <input type="hidden" name="raiderId" value={s.id} />
                          <Button type="submit" variant="ghost" size="sm" aria-label={`Take ${s.name} off this raid`}>
                            Remove
                          </Button>
                        </form>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Add raiders</CardTitle>
          <CardDescription>
            Each starts confirmed, in their usual role. Last online is from the guild roster.{' '}
            <Link href="/raids/raiders" className="underline underline-offset-4">
              Manage raiders
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {notIn.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {everyone.length === 0 ? 'No raiders yet: add them from the guild roster first.' : 'Everyone is in.'}
            </p>
          ) : (
            <form action={addToRaid} className="space-y-4">
              <input type="hidden" name="raidId" value={raid.id} />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[...RAID_ROLES, null].map((role) => {
                  const group = notIn.filter((r) => r.role === role)
                  if (group.length === 0) return null
                  return (
                    <fieldset key={role ?? 'none'} className="space-y-1">
                      <legend className="mb-1 text-sm font-medium">{role ? RAID_ROLE_LABELS[role] : 'No usual role'}</legend>
                      {group.map((r) => (
                        <label key={r.id} className="flex items-baseline gap-2 text-sm">
                          <input type="checkbox" name="raiderId" value={r.id} className="translate-y-0.5" />
                          <span className={classTextColor(r.class)}>{r.name}</span>
                          <RaiderFacts raider={r} seen={seen.get(r.name)} inline />
                        </label>
                      ))}
                    </fieldset>
                  )
                })}
              </div>
              <Button type="submit">Add to raid</Button>
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Raid details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <details>
            <summary className="cursor-pointer text-sm underline underline-offset-4">Change the raid</summary>
            <div className="pt-4">
              <RaidForm
                action={updateRaid}
                raid={{
                  id: raid.id,
                  instance,
                  title: raid.title ?? '',
                  startsAt: utcToZonedInput(raid.starts_at, HOME_ZONE),
                  size: raid.size,
                  note: raid.note ?? '',
                }}
              />
            </div>
          </details>
          <form action={deleteRaid}>
            <input type="hidden" name="id" value={raid.id} />
            <Button type="submit" variant="destructive" size="sm">
              Delete this raid
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

function Counts({ title, items }: { title: string; items: readonly (readonly [string, number])[] }) {
  return (
    <div>
      <div className="mb-1 font-medium">{title}</div>
      <ul className="space-y-0.5">
        {items
          .filter(([, n]) => n > 0)
          .map(([label, n]) => (
            <li key={label} className="flex justify-between gap-4">
              <span className="text-muted-foreground">{label}</span>
              <span className="tabular-nums">{n}</span>
            </li>
          ))}
        {items.every(([, n]) => n === 0) ? <li className="text-muted-foreground">—</li> : null}
      </ul>
    </div>
  )
}

/** Region, experience and last online, small. */
function RaiderFacts({ raider, seen, inline }: { raider: Raider; seen?: Seen; inline?: boolean }) {
  const parts = [
    raider.region,
    raider.experience ? EXPERIENCE_LABELS[raider.experience] : null,
    seen ? (seen.online ? 'online' : seen.last_online_hours != null ? formatHoursAgo(seen.last_online_hours) : null) : null,
  ].filter(Boolean)
  if (parts.length === 0) return null
  return inline ? (
    <span className="text-xs text-muted-foreground">{parts.join(' · ')}</span>
  ) : (
    <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
      {raider.experience === 'learning' ? <Badge variant="secondary">Learning</Badge> : null}
      {parts.filter((p) => p !== 'Learning').join(' · ')}
    </div>
  )
}
