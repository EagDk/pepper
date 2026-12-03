import Link from 'next/link'
import { Suspense } from 'react'

import { AutoSelect } from '@/components/auto-select'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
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
import { formatHoursAgo, formatToken } from '@/lib/format'
import { CLASSES, EXPERIENCE, EXPERIENCE_LABELS, RAID_ROLE_LABELS, RAID_ROLES, REGIONS } from '@/lib/raids'
import { createClient } from '@/lib/supabase/server'
import { classTextColor } from '@/lib/wow'

import { deleteRaider, importRaiders, updateRaider } from '../actions'
import { RaiderForm } from './raider-form'

export default function RaidersPage() {
  return (
    <div className="space-y-6">
      <Link href="/raids" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← Raids
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Raiders</h1>
        <p className="text-muted-foreground">
          Who you plan with: where they play from, how experienced they are, and their usual role.
          Only you see this.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading raiders…</p>}>
        <Raiders />
      </Suspense>
    </div>
  )
}

type Member = { roster_id: string; name: string; level: number | null; rank: string | null; online: boolean; last_online_hours: number | null }

const options = (list: readonly string[], label: (v: string) => string) => [
  { value: '', label: '—' },
  ...list.map((v) => ({ value: v, label: label(v) })),
]

async function Raiders() {
  await requireUser()
  const supabase = await createClient()
  const [raiders, rosters, members] = await Promise.all([
    fetchAll<{ id: string; name: string; class: string | null; region: string | null; experience: string | null; role: string | null; note: string | null }>(
      (from, to) => supabase.from('wfs_raiders').select('id, name, class, region, experience, role, note').order('name').range(from, to),
    ),
    supabase.from('wfs_guild_rosters').select('id, guild, world').order('guild'),
    fetchAll<Member>((from, to) =>
      supabase.from('wfs_guild_members').select('roster_id, name, level, rank, online, last_online_hours').order('roster_id').order('position').range(from, to),
    ),
  ])
  if (raiders.error) return <p className="text-destructive">Could not load your raiders: {raiders.error}</p>

  const seen = new Map<string, Member>()
  for (const m of members.data) if (!seen.has(m.name)) seen.set(m.name, m)
  const names = new Set(raiders.data.map((r) => r.name))
  const count = (pick: (r: (typeof raiders.data)[number]) => string | null, value: string) =>
    raiders.data.filter((r) => pick(r) === value).length

  return (
    <div className="space-y-6">
      {(rosters.data ?? []).map((roster) => {
        const new60 = members.data.filter((m) => m.roster_id === roster.id && (m.level ?? 0) >= 60 && !names.has(m.name)).length
        return (
          <Card key={roster.id}>
            <CardHeader>
              <CardTitle>From {roster.guild}</CardTitle>
              <CardDescription>
                Adds guild members at or above a level, with their class. Raiders already here keep
                their tags. {new60 > 0 ? `${new60} level-60 members are not raiders yet.` : 'Every level-60 member is a raider.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form action={importRaiders} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="rosterId" value={roster.id} />
                <label className="space-y-2 text-sm">
                  <span className="block font-medium">From level</span>
                  <Input name="minLevel" type="number" min={1} max={200} defaultValue={60} className="w-24" />
                </label>
                <Button type="submit">Add from the roster</Button>
              </form>
            </CardContent>
          </Card>
        )
      })}

      <Card>
        <CardHeader>
          <CardTitle>Add someone by hand</CardTitle>
          <CardDescription>For people outside the guild, or not on the roster yet.</CardDescription>
        </CardHeader>
        <CardContent>
          <RaiderForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{raiders.data.length} raiders</CardTitle>
          <CardDescription>
            {count((r) => r.region, 'EU')} EU, {count((r) => r.region, 'US')} US ·{' '}
            {EXPERIENCE.map((e) => `${count((r) => r.experience, e)} ${EXPERIENCE_LABELS[e].toLowerCase()}`).join(', ')}.
            Changes save as you make them; press Enter to save a note.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {raiders.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">No raiders yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>From</TableHead>
                  <TableHead>Experience</TableHead>
                  <TableHead>Usual role</TableHead>
                  <TableHead>Note</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {raiders.data.map((r) => {
                  const m = seen.get(r.name)
                  const fields = { id: r.id }
                  return (
                    <TableRow key={r.id}>
                      <TableCell>
                        <span className={`font-medium ${classTextColor(r.class)}`}>{r.name}</span>
                        <div className="text-xs text-muted-foreground">
                          {m
                            ? [m.level ? `Level ${m.level}` : null, m.rank, m.online ? 'online' : formatHoursAgo(m.last_online_hours)]
                                .filter(Boolean)
                                .join(' · ')
                            : 'Not on the roster'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <AutoSelect action={updateRaider} fields={fields} name="class" value={r.class ?? ''} label={`Class of ${r.name}`} options={options(CLASSES, formatToken)} />
                      </TableCell>
                      <TableCell>
                        <AutoSelect action={updateRaider} fields={fields} name="region" value={r.region ?? ''} label={`Where ${r.name} plays from`} options={options(REGIONS, (v) => v)} />
                      </TableCell>
                      <TableCell>
                        <AutoSelect
                          action={updateRaider}
                          fields={fields}
                          name="experience"
                          value={r.experience ?? ''}
                          label={`Experience of ${r.name}`}
                          options={options(EXPERIENCE, (v) => EXPERIENCE_LABELS[v as keyof typeof EXPERIENCE_LABELS])}
                        />
                      </TableCell>
                      <TableCell>
                        <AutoSelect
                          action={updateRaider}
                          fields={fields}
                          name="role"
                          value={r.role ?? ''}
                          label={`Usual role of ${r.name}`}
                          options={options(RAID_ROLES, (v) => RAID_ROLE_LABELS[v as keyof typeof RAID_ROLE_LABELS])}
                        />
                      </TableCell>
                      <TableCell>
                        <form action={saveNote}>
                          <input type="hidden" name="id" value={r.id} />
                          <Input name="note" defaultValue={r.note ?? ''} maxLength={200} aria-label={`Note on ${r.name}`} className="h-7 min-w-32" />
                        </form>
                      </TableCell>
                      <TableCell className="text-right">
                        <form action={deleteRaider}>
                          <input type="hidden" name="id" value={r.id} />
                          <Button type="submit" variant="ghost" size="sm" title="Also takes them off every raid" aria-label={`Delete ${r.name}`}>
                            Delete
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
    </div>
  )
}

/** A plain form posts no `field`: name it here, so updateRaider knows what changed. */
async function saveNote(formData: FormData) {
  'use server'
  formData.set('field', 'note')
  await updateRaider(formData)
}
