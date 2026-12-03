// Guild-Muster's vocabulary, as the roster shows and filters it: attunements, raid roles and
// professions, plus the filters themselves (pure, tested in muster.test.ts). The data comes from
// wfs_muster_members, the profiles guild members share through Guild-Muster.

// Types only from the ingest schema: this file runs in the browser too, and zod stays out of it.
import type { MusterRole } from './ingest/schema'
import { canEnchant } from './wow'

/** The level cap: "60 only". */
export const MAX_LEVEL = 60

/**
 * The attunements Guild-Muster knows (its Data/Raids.lua, 0.31.79), in its order. `required`
 * is Guild-Muster's own flag: the raid cannot be entered without it. Unknown ids still show.
 */
export const ATTUNEMENTS = [
  { id: 'onyxia', name: "Onyxia's Lair", short: 'Onyxia', required: true },
  { id: 'hyjal', name: 'Hyjal Summit', short: 'Hyjal', required: false },
  { id: 'barrow', name: 'Barrow Deeps', short: 'Barrow', required: false },
] as const

export function attunementName(id: string): string {
  return ATTUNEMENTS.find((a) => a.id === id)?.name ?? id
}

export function attunementShort(id: string): string {
  return ATTUNEMENTS.find((a) => a.id === id)?.short ?? id
}

/** Known attunements first, in Guild-Muster's order, then any others as they came. */
export function sortAttunements(ids: string[]): string[] {
  const rank = (id: string) => {
    const i = ATTUNEMENTS.findIndex((a) => a.id === id)
    return i === -1 ? ATTUNEMENTS.length : i
  }
  return [...ids].sort((a, b) => rank(a) - rank(b))
}

/** Every raid role, by the Record type: a role added to the schema fails to compile here. */
export const ROLE_LABELS: Record<MusterRole, string> = {
  tank: 'Tank',
  healer: 'Healer',
  melee: 'Melee',
  ranged: 'Ranged',
}

export const ROLES = Object.keys(ROLE_LABELS) as MusterRole[]

export function isMusterRole(value: unknown): value is MusterRole {
  return ROLES.some((r) => r === value)
}

/** Professions that take a slot; Cooking, First Aid and Fishing are secondary. */
const PRIMARY_PROFESSIONS = new Set([
  'Alchemy',
  'Blacksmithing',
  'Enchanting',
  'Engineering',
  'Herbalism',
  'Leatherworking',
  'Mining',
  'Skinning',
  'Tailoring',
])

export interface Profession {
  name: string
  skill: number
  max: number
}

export interface GearPiece {
  slot: number
  id: number
  ench?: number
}

/** One member's Guild-Muster profile, as the roster uses it. */
export interface MusterProfile {
  level: number | null
  role: MusterRole | null
  flex: MusterRole | null
  ready: boolean
  isMain: boolean
  mainName: string | null
  attuned: string[]
  verified: string[]
  professions: Profession[]
  gear: GearPiece[]
  gearAt: string | null
}

/** A roster member (Pepper's roster), with their Guild-Muster profile when they share one. */
export interface RosterMember {
  position: number
  name: string
  class: string | null
  level: number | null
  rank: string | null
  rankIndex: number | null
  note: string | null
  officerNote: string | null
  online: boolean
  lastOnlineHours: number | null
  muster: MusterProfile | null
}

export function primaryProfessions(professions: Profession[]): Profession[] {
  return professions.filter((p) => PRIMARY_PROFESSIONS.has(p.name))
}

/**
 * Guild-Muster's key for a roster name (R.Key): the name in ASCII lower case, as Lua's
 * string.lower does. Profiles are stored under that key (`member_key`), so a roster row finds
 * its profile with it.
 */
export function memberKey(name: string): string {
  return name.replace(/[A-Z]/g, (c) => c.toLowerCase())
}

/** A stored profession list or gear list (jsonb), read defensively: bad entries are dropped. */
export function readProfessions(value: unknown): Profession[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (p): p is Profession =>
      typeof p === 'object' && p !== null && typeof p.name === 'string' && Number.isInteger(p.skill) && Number.isInteger(p.max),
  )
}

export function readGear(value: unknown): GearPiece[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (g): g is GearPiece =>
      typeof g === 'object' &&
      g !== null &&
      Number.isInteger(g.slot) &&
      Number.isInteger(g.id) &&
      (g.ench === undefined || Number.isInteger(g.ench)),
  )
}

// ── Enchants ─────────────────────────────────────────────────────────────────

/**
 * Of the gear's enchantable pieces, how many carry an enchant. An off hand whose item class is
 * unknown counts as enchantable (lib/wow canEnchant), so a held-in-off-hand item can show as
 * missing one until the player's own client has seen it.
 */
export function enchantCount(
  gear: GearPiece[],
  infoOf: (id: number) => { classId: number | null; subclassId: number | null } | undefined,
): { enchanted: number; enchantable: number } {
  let enchanted = 0
  let enchantable = 0
  for (const piece of gear) {
    if (!canEnchant(piece.slot, infoOf(piece.id))) continue
    enchantable++
    if (piece.ench) enchanted++
  }
  return { enchanted, enchantable }
}

// ── Filters ──────────────────────────────────────────────────────────────────

export interface RosterFilters {
  /** Level 60 only. */
  maxLevel: boolean
  ready: boolean
  /** Attuned to all of these. */
  attuned: string[]
  /** Count only attunements the game verified ("Verified only"). */
  verifiedOnly: boolean
  /** Plays this role, as main role or "can also play". */
  role: MusterRole | null
  mainsOnly: boolean
}

export const NO_FILTERS: RosterFilters = {
  maxLevel: false,
  ready: false,
  attuned: [],
  verifiedOnly: false,
  role: null,
  mainsOnly: false,
}

/** Whether any filter needs a Guild-Muster profile to pass. */
export function needsProfile(f: RosterFilters): boolean {
  return f.ready || f.attuned.length > 0 || f.role !== null || f.mainsOnly
}

export function matchesFilters(m: RosterMember, f: RosterFilters): boolean {
  // Pepper's roster level is the game's; the profile's is what the member last shared.
  if (f.maxLevel && (m.level ?? m.muster?.level) !== MAX_LEVEL) return false
  const p = m.muster
  if (!p) return !needsProfile(f)
  if (f.ready && !p.ready) return false
  if (f.mainsOnly && !p.isMain) return false
  if (f.role && p.role !== f.role && p.flex !== f.role) return false
  const have = f.verifiedOnly ? p.verified : p.attuned
  return f.attuned.every((id) => have.includes(id))
}

// The filters live in the URL, so a filtered list can be bookmarked:
// ?lvl=60&ready=1&att=onyxia,hyjal&verified=1&role=tank&mains=1

const ATTUNEMENT_ID = /^[a-z0-9_]{1,24}$/

export function filtersFromParams(params: URLSearchParams): RosterFilters {
  const role = params.get('role')
  return {
    maxLevel: params.get('lvl') === String(MAX_LEVEL),
    ready: params.get('ready') === '1',
    attuned: [...new Set((params.get('att') ?? '').split(',').filter((id) => ATTUNEMENT_ID.test(id)))].slice(0, 8),
    verifiedOnly: params.get('verified') === '1',
    role: isMusterRole(role) ? role : null,
    mainsOnly: params.get('mains') === '1',
  }
}

export function filtersToParams(f: RosterFilters): string {
  const params = new URLSearchParams()
  if (f.maxLevel) params.set('lvl', String(MAX_LEVEL))
  if (f.ready) params.set('ready', '1')
  if (f.attuned.length) params.set('att', f.attuned.join(','))
  if (f.verifiedOnly) params.set('verified', '1')
  if (f.role) params.set('role', f.role)
  if (f.mainsOnly) params.set('mains', '1')
  // Commas stay readable in the address bar.
  return params.toString().replaceAll('%2C', ',')
}
