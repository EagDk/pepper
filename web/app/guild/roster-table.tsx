'use client'

import { useSearchParams } from 'next/navigation'
import { Fragment, useMemo, useState } from 'react'

import { ItemLink } from '@/components/item-link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDateTime, formatHoursAgo, formatToken } from '@/lib/format'
import {
  ATTUNEMENTS,
  attunementName,
  attunementShort,
  enchantCount,
  filtersFromParams,
  filtersToParams,
  isMusterRole,
  matchesFilters,
  MAX_LEVEL,
  needsProfile,
  NO_FILTERS,
  primaryProfessions,
  ROLE_LABELS,
  ROLES,
  sortAttunements,
  type MusterProfile,
  type RosterFilters,
  type RosterMember,
} from '@/lib/muster'
import { canEnchant, classTextColor, SLOT_NAMES } from '@/lib/wow'

export interface ItemSummary {
  name: string
  quality: number | null
  classId: number | null
  subclassId: number | null
}

const selectClass =
  'h-8 rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30'

/**
 * The guild roster with Guild-Muster's profiles, filtered in the browser. The filters live in
 * the URL (replaceState, no server round trip), so a filtered list can be bookmarked.
 */
export function RosterTable({
  members,
  officerNotes,
  hasMuster,
  items,
}: {
  members: RosterMember[]
  officerNotes: boolean
  /** Whether Guild-Muster profiles exist for this guild: without them, only the level filter. */
  hasMuster: boolean
  /** Names and classes of gear the player's own client has seen; other items show their id. */
  items: Record<number, ItemSummary>
}) {
  const params = useSearchParams()
  const [filters, setFilters] = useState<RosterFilters>(() => filtersFromParams(new URLSearchParams(params.toString())))
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set())

  const shown = useMemo(() => members.filter((m) => matchesFilters(m, filters)), [members, filters])
  const filtered = filters.maxLevel || needsProfile(filters)

  const update = (next: Partial<RosterFilters>) => {
    const merged = { ...filters, ...next }
    setFilters(merged)
    const query = filtersToParams(merged)
    window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname)
  }
  const toggleOpen = (position: number) =>
    setOpen((current) => {
      const next = new Set(current)
      if (!next.delete(position)) next.add(position)
      return next
    })

  const columns = 6 + (hasMuster ? 4 : 0) + (officerNotes ? 1 : 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <Check label={`Level ${MAX_LEVEL} only`} checked={filters.maxLevel} onChange={(maxLevel) => update({ maxLevel })} />
        {hasMuster ? (
          <>
            <Check label="Raid ready" checked={filters.ready} onChange={(ready) => update({ ready })} />
            {ATTUNEMENTS.map((a) => (
              <Check
                key={a.id}
                label={a.name}
                checked={filters.attuned.includes(a.id)}
                onChange={(on) =>
                  update({ attuned: on ? [...filters.attuned, a.id] : filters.attuned.filter((id) => id !== a.id) })
                }
              />
            ))}
            <Check label="Verified only" checked={filters.verifiedOnly} onChange={(verifiedOnly) => update({ verifiedOnly })} />
            <label className="flex items-center gap-2">
              <span className="text-muted-foreground">Plays</span>
              <select
                className={selectClass}
                value={filters.role ?? ''}
                onChange={(e) => update({ role: isMusterRole(e.target.value) ? e.target.value : null })}
              >
                <option value="">any role</option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </label>
            <Check label="Mains only" checked={filters.mainsOnly} onChange={(mainsOnly) => update({ mainsOnly })} />
          </>
        ) : null}
        {filtered ? (
          <Button variant="ghost" size="sm" onClick={() => update(NO_FILTERS)}>
            Clear filters
          </Button>
        ) : null}
        <span className="ml-auto text-muted-foreground tabular-nums">
          {filtered ? `${shown.length} of ${members.length}` : `${members.length} members`}
        </span>
      </div>

      {hasMuster ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          Attunements, as Guild-Muster shows them:
          <Badge variant="secondary">Onyxia ✓</Badge> verified: the member&rsquo;s own Guild-Muster
          found the attunement quest done or the key in their bags or bank ·
          <Badge variant="outline" className="text-muted-foreground">
            Onyxia
          </Badge>
          self-reported: ticked by the member, not checked. Guild-Muster can only check Onyxia so
          far: Hyjal Summit and Barrow Deeps are always self-reported, and so are role and raid
          ready.
        </p>
      ) : null}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead className="text-right">Level</TableHead>
            <TableHead>Rank</TableHead>
            {hasMuster ? (
              <>
                <TableHead>Role</TableHead>
                <TableHead>Raid ready</TableHead>
                <TableHead>Attunements</TableHead>
                <TableHead>Professions</TableHead>
              </>
            ) : null}
            <TableHead>Note</TableHead>
            {officerNotes ? <TableHead>Officer note</TableHead> : null}
            <TableHead>Last online</TableHead>
            <TableHead className="w-0" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((m) => {
            const p = m.muster
            const isOpen = open.has(m.position)
            return (
              <Fragment key={m.position}>
                <TableRow>
                  <TableCell>
                    <span className={`font-medium ${classTextColor(m.class)}`}>{m.name}</span>
                    {m.class ? <span className="text-xs text-muted-foreground"> {formatToken(m.class)}</span> : null}
                    {p?.mainName ? (
                      <div className="text-xs text-muted-foreground">alt of {p.mainName}</div>
                    ) : p?.isMain ? (
                      <div className="text-xs text-muted-foreground">main</div>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{m.level ?? p?.level ?? '—'}</TableCell>
                  <TableCell>{m.rank ?? '—'}</TableCell>
                  {hasMuster ? (
                    <>
                      <TableCell>
                        {p?.role ? (
                          ROLE_LABELS[p.role]
                        ) : p ? (
                          <span
                            className="text-muted-foreground"
                            title="No main role picked in Guild-Muster. Its own editor shows Ranged until one is picked, but saves nothing."
                          >
                            no role set
                          </span>
                        ) : (
                          ''
                        )}
                        {/* "Can also play", unless it repeats the main role (Guild-Muster saves both as picked). */}
                        {p?.flex && p.flex !== p.role ? (
                          <span className="text-muted-foreground"> · {ROLE_LABELS[p.flex]}</span>
                        ) : null}
                      </TableCell>
                      <TableCell>{p?.ready ? <Badge variant="secondary">Ready</Badge> : null}</TableCell>
                      <TableCell>{p ? <Attunements profile={p} /> : null}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {p
                          ? primaryProfessions(p.professions)
                              .map((pr) => `${pr.name} ${pr.skill}`)
                              .join(' · ')
                          : null}
                      </TableCell>
                    </>
                  ) : null}
                  <TableCell>{m.note ?? ''}</TableCell>
                  {officerNotes ? <TableCell>{m.officerNote ?? ''}</TableCell> : null}
                  <TableCell>
                    {m.online ? (
                      <Badge variant="secondary">Online</Badge>
                    ) : (
                      <span className="text-muted-foreground">{formatHoursAgo(m.lastOnlineHours)}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {p && (p.gear.length > 0 || p.professions.length > 0) ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? 'Hide' : 'Show'} ${m.name}'s gear`}
                        onClick={() => toggleOpen(m.position)}
                      >
                        {isOpen ? 'Hide' : 'Gear'}
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
                {isOpen && p ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={columns} className="bg-muted/30">
                      <Profile profile={p} items={items} />
                    </TableCell>
                  </TableRow>
                ) : null}
              </Fragment>
            )
          })}
          {shown.length === 0 ? (
            <TableRow>
              <TableCell colSpan={columns} className="text-muted-foreground">
                No one matches these filters.
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
    </div>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2">
      <input type="checkbox" className="size-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

/** Confirmed by the game: filled. Ticked by the player only: outlined. */
function Attunements({ profile }: { profile: MusterProfile }) {
  return (
    <div className="flex flex-wrap gap-1">
      {sortAttunements(profile.attuned).map((id) =>
        profile.verified.includes(id) ? (
          <Badge key={id} variant="secondary" title={`${attunementName(id)}: verified by the game`}>
            {attunementShort(id)} ✓
          </Badge>
        ) : (
          <Badge key={id} variant="outline" className="text-muted-foreground" title={`${attunementName(id)}: self-reported`}>
            {attunementShort(id)}
          </Badge>
        ),
      )}
    </div>
  )
}

function Profile({ profile, items }: { profile: MusterProfile; items: Record<number, ItemSummary> }) {
  const gear = [...profile.gear].sort((a, b) => a.slot - b.slot)
  const { enchanted, enchantable } = enchantCount(gear, (id) => items[id])
  return (
    <div className="space-y-3 py-1">
      {profile.professions.length > 0 ? (
        <p className="text-sm">
          {profile.professions.map((pr) => `${pr.name} ${pr.skill}/${pr.max}`).join(' · ')}
        </p>
      ) : null}
      {gear.length > 0 ? (
        <>
          <p className="text-sm text-muted-foreground">
            Gear as shared on {formatDateTime(profile.gearAt)} · enchants on {enchanted} of {enchantable} enchantable
            pieces
          </p>
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            {gear.map((piece) => (
              <div key={piece.slot} className="flex items-baseline gap-2">
                <dt className="w-20 shrink-0 text-muted-foreground">{SLOT_NAMES[piece.slot] ?? `Slot ${piece.slot}`}</dt>
                <dd className="min-w-0">
                  <ItemLink id={piece.id} info={items[piece.id]} />
                  {canEnchant(piece.slot, items[piece.id]) ? (
                    piece.ench ? (
                      <span className="text-xs text-muted-foreground"> · enchanted</span>
                    ) : (
                      <span className="text-xs text-amber-400"> · no enchant</span>
                    )
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">No gear shared.</p>
      )}
    </div>
  )
}
