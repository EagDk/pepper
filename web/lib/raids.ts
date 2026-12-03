// The raid planner's vocabulary and arithmetic. Pure, so it is tested without a database.
// One guild on a US server, raiders in the EU and the US: times are stored in UTC and shown in
// the zones below.

export const INSTANCES = ['mc', 'ony', 'bwl', 'zg', 'aq20', 'aq40', 'naxx', 'other'] as const
export type Instance = (typeof INSTANCES)[number]

export const RAID_SIZES = [10, 20, 40] as const
export type RaidSize = (typeof RAID_SIZES)[number]

export const INSTANCE_INFO: Record<Instance, { name: string; size: RaidSize }> = {
  mc: { name: 'Molten Core', size: 40 },
  ony: { name: "Onyxia's Lair", size: 40 },
  bwl: { name: 'Blackwing Lair', size: 40 },
  zg: { name: "Zul'Gurub", size: 20 },
  aq20: { name: "Ruins of Ahn'Qiraj", size: 20 },
  aq40: { name: "Temple of Ahn'Qiraj", size: 40 },
  naxx: { name: 'Naxxramas', size: 40 },
  other: { name: 'Other', size: 40 },
}

export const RAID_ROLES = ['tank', 'healer', 'melee', 'ranged'] as const
export type RaidRole = (typeof RAID_ROLES)[number]
export const RAID_ROLE_LABELS: Record<RaidRole, string> = {
  tank: 'Tank',
  healer: 'Healer',
  melee: 'Melee',
  ranged: 'Ranged',
}

export const EXPERIENCE = ['veteran', 'experienced', 'learning', 'alt'] as const
export type Experience = (typeof EXPERIENCE)[number]
export const EXPERIENCE_LABELS: Record<Experience, string> = {
  veteran: 'Veteran',
  experienced: 'Experienced',
  learning: 'Learning',
  alt: 'Alt',
}

export const REGIONS = ['EU', 'US'] as const
export type Region = (typeof REGIONS)[number]

export const SLOT_STATUSES = ['confirmed', 'tentative', 'bench', 'absent'] as const
export type SlotStatus = (typeof SLOT_STATUSES)[number]
export const SLOT_STATUS_LABELS: Record<SlotStatus, string> = {
  confirmed: 'Confirmed',
  tentative: 'Tentative',
  bench: 'Bench',
  absent: 'Absent',
}
/** Statuses that can hold a spot in a group. */
export const IN_GROUP_STATUSES: readonly SlotStatus[] = ['confirmed', 'tentative']

export const CLASSES = ['DRUID', 'HUNTER', 'MAGE', 'PALADIN', 'PRIEST', 'ROGUE', 'SHAMAN', 'WARLOCK', 'WARRIOR'] as const
export type CharacterClass = (typeof CLASSES)[number]

export const GROUP_SIZE = 5
export const groupCount = (size: number) => Math.ceil(size / GROUP_SIZE)

/** A value from a list, or null: for reading database text into the types above. */
export function oneOf<T extends string>(list: readonly T[], value: unknown): T | null {
  return typeof value === 'string' && (list as readonly string[]).includes(value) ? (value as T) : null
}

// ── Composition ──────────────────────────────────────────────────────────────

export interface SlotFacts {
  status: SlotStatus
  role: RaidRole | null
  experience: Experience | null
  region: Region | null
  groupNo: number | null
}

type Tally<K extends string> = Record<K | 'unset', number>

function tally<K extends string>(keys: readonly K[], values: (K | null)[]): Tally<K> {
  const out = Object.fromEntries([...keys, 'unset'].map((k) => [k, 0])) as Tally<K>
  for (const v of values) out[v ?? 'unset'] += 1
  return out
}

/** Who is going, by role, region and experience. Roles and the rest count confirmed only. */
export function composition(slots: SlotFacts[], size: number) {
  const confirmed = slots.filter((s) => s.status === 'confirmed')
  const statuses = tally(SLOT_STATUSES, slots.map((s) => s.status))
  return {
    statuses,
    open: Math.max(0, size - confirmed.length),
    over: Math.max(0, confirmed.length - size),
    roles: tally(RAID_ROLES, confirmed.map((s) => s.role)),
    regions: tally(REGIONS, confirmed.map((s) => s.region)),
    experience: tally(EXPERIENCE, confirmed.map((s) => s.experience)),
  }
}

/** How many are in each group, 1..groupCount(size). */
export function groupLoad(slots: Pick<SlotFacts, 'groupNo'>[], size: number): number[] {
  const load = Array.from({ length: groupCount(size) }, () => 0)
  for (const s of slots) {
    if (s.groupNo != null && s.groupNo >= 1 && s.groupNo <= load.length) load[s.groupNo - 1] += 1
  }
  return load
}

// ── Time zones ───────────────────────────────────────────────────────────────

/** Where each raid's start is shown: yours first, then the US raiders'. */
export const TIME_ZONES = [
  { id: 'Europe/Copenhagen', label: 'Copenhagen' },
  { id: 'America/New_York', label: 'US East' },
  { id: 'America/Los_Angeles', label: 'US West' },
] as const
export type TimeZoneId = (typeof TIME_ZONES)[number]['id']
export const HOME_ZONE: TimeZoneId = 'Europe/Copenhagen'

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

/** The zone's offset from UTC, in ms, at an instant. */
function offsetAt(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant))
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return wall - Math.floor(instant / 1000) * 1000
}

/**
 * A datetime-local value ("2026-12-08T20:00") read as wall-clock time in a zone → the UTC
 * instant. A time skipped by a DST change moves forward an hour, as clocks do.
 */
export function zonedToUtc(local: string, timeZone: string): Date | null {
  const m = LOCAL_INPUT.exec(local)
  if (!m) return null
  const [year, month, day, hour, minute] = m.slice(1).map(Number) as [number, number, number, number, number]
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null
  const wall = Date.UTC(year, month - 1, day, hour, minute)
  if (new Date(wall).getUTCDate() !== day) return null // 31 Feb and friends
  let guess = wall - offsetAt(wall, timeZone)
  guess = wall - offsetAt(guess, timeZone)
  return new Date(guess)
}

/** An instant as a datetime-local value in a zone, for prefilling a form. */
export function utcToZonedInput(iso: string, timeZone: string): string {
  const instant = new Date(iso).getTime()
  const wall = new Date(instant + offsetAt(instant, timeZone))
  return wall.toISOString().slice(0, 16)
}

/** "Tue 8 Dec, 20:00" in a zone. */
export function formatInZone(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso))
}

/** "Tue 20:00" in a zone: enough next to the full date in another. */
export function formatTimeInZone(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso))
}

// ── Coming up or past ────────────────────────────────────────────────────────

/** A raid stays under "coming up" until six hours after it starts. */
const STILL_ON_MS = 6 * 60 * 60 * 1000

/** Raids still coming up (soonest first), and the last ten before them (newest first). */
export function splitByTime<T extends { starts_at: string }>(raids: T[], now: number) {
  const sorted = [...raids].sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const cutoff = now - STILL_ON_MS
  return {
    upcoming: sorted.filter((r) => new Date(r.starts_at).getTime() >= cutoff),
    past: sorted.filter((r) => new Date(r.starts_at).getTime() < cutoff).reverse().slice(0, 10),
  }
}

/** The clock, read outside render code. Call it only after a request-time read (the session). */
export function requestTime(): number {
  return Date.now()
}
