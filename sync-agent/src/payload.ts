import type { LuaValue } from './lua.js'

// The agent's half of the ingest contract (v1.0). The server's half, which is the authority,
// is web/lib/ingest/schema.ts; web/lib/ingest/contract.test.ts checks the two agree on the
// addon's own output. The limits below repeat the server's, so a bad value is dropped here
// with a warning instead of the whole upload being refused there.

export const INGEST_VERSION = 1
/** The SavedVariables global Pepper writes, and the layout this agent reads (PepperDB.schema). */
export const ADDON_GLOBAL = 'PepperDB'
export const ADDON_SCHEMA = 1
/** Keep each request well under the server's 2 MB limit. */
export const MAX_PAYLOAD_BYTES = 900_000
/** At most this many of each per request; the server's caps are at least these. */
export const MAX_PER_REQUEST = { characters: 200, guilds: 50, items: 20_000, musters: 10 } as const

export const LIMITS = {
  items: 2000,
  members: 2000,
  itemInfos: 20000,
  /** WoW's guild cap. */
  musterMembers: 1000,
  attunements: 8,
  professions: 12,
} as const

export const RULESETS = ['normal', 'pvp', 'rp', 'rppvp', 'hardcore'] as const
/** Guild-Muster's raid roles. */
export const MUSTER_ROLES = ['tank', 'healer', 'melee', 'ranged'] as const
export type MusterRole = (typeof MUSTER_ROLES)[number]

export interface ItemEntry {
  id: number
  count: number
  ench?: number
  suffix?: number
}

export interface EquippedEntry {
  slot: number
  id: number
  ench?: number
  suffix?: number
  enchText?: string
}

export interface Info {
  capturedAt: number
  class?: string
  race?: string
  faction?: string
  level?: number
  /** Copper. */
  money?: number
  zone?: string
  guild?: string
  guildRank?: string
}

export interface Section<T> {
  capturedAt: number
  items: T[]
}

export interface CharacterPayload {
  guid: string
  name: string
  world: string
  ruleset?: (typeof RULESETS)[number]
  region?: string
  info?: Info
  equipped?: Section<EquippedEntry>
  bags?: Section<ItemEntry>
  bank?: Section<ItemEntry>
  mail?: Section<ItemEntry> & { money?: number }
}

export interface Member {
  name: string
  guid?: string
  rank?: string
  rankIndex?: number
  level?: number
  class?: string
  zone?: string
  note?: string
  officerNote?: string
  online: boolean
  lastOnlineHours?: number
}

export interface GuildPayload {
  world: string
  guild: string
  region?: string
  capturedAt: number
  capturedBy?: string
  includesOffline?: boolean
  members: Member[]
}

export interface ItemInfo {
  id: number
  name: string
  quality?: number
  classId?: number
  subclassId?: number
}

/** One guild member's Guild-Muster profile, as they shared it with the guild. */
export interface MusterMember {
  /** Guild-Muster's member key: the roster's two-part name in lower case. The identity. */
  key: string
  /** The profile's own name, else the key. Not an identity: it can be just the first word. */
  name: string
  class?: string
  level?: number
  /** Main role, and "can also play". */
  role?: MusterRole
  flex?: MusterRole
  ready: boolean
  /** This character is its player's main. */
  main: boolean
  /** For an alt whose main Guild-Muster knows: the main's name. */
  mainName?: string
  /** Attunement ids ("onyxia"), ticked by the player or confirmed by the game. */
  attuned: string[]
  /** The ones the game confirmed; always within `attuned`. */
  verified: string[]
  professions: { name: string; skill: number; max: number }[]
  gear: { slot: number; id: number; ench?: number }[]
  gearAt?: number
}

/** What Guild-Muster knew about one guild when it last saved (`capturedAt`). */
export interface MusterPayload {
  guild: string
  capturedAt: number
  members: MusterMember[]
}

export interface IngestPayload {
  v: typeof INGEST_VERSION
  agent: string
  characters: CharacterPayload[]
  guilds: GuildPayload[]
  items: ItemInfo[]
  /** From GuildMuster.lua, which the agent sends on its own: never alongside the rest. */
  musters?: MusterPayload[]
}

export interface Extracted {
  characters: CharacterPayload[]
  guilds: GuildPayload[]
  items: ItemInfo[]
  warnings: string[]
}

// ── Reading Lua values safely ────────────────────────────────────────────────

export type LuaObject = { [key: string]: LuaValue }

export const isObject = (value: LuaValue | undefined): value is LuaObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const int = (value: LuaValue | undefined, min: number, max: number): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined

export function text(value: LuaValue | undefined, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length >= 1 && trimmed.length <= max ? trimmed : undefined
}

/** A Lua list. An empty Lua table parses as {}, which is an empty list here. */
function list(value: LuaValue | undefined): LuaValue[] | undefined {
  if (Array.isArray(value)) return value
  if (isObject(value) && Object.keys(value).length === 0) return []
  return undefined
}

const MIN_EPOCH = 1_000_000_000
const MAX_EPOCH = 4_102_444_800
export const epoch = (value: LuaValue | undefined) => int(value, MIN_EPOCH, MAX_EPOCH)
const INT32 = 2_147_483_647
export const itemId = (value: LuaValue | undefined) => int(value, 1, INT32)
/** Enchant and suffix ids: non-zero, and suffixes can be negative. */
export const modifier = (value: LuaValue | undefined) => {
  const n = int(value, -INT32, INT32)
  return n === 0 ? undefined : n
}

/** Copy defined values only, so payloads hold no `undefined` keys. */
export function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T
}

// ── Sections ─────────────────────────────────────────────────────────────────

function itemEntries(value: LuaValue | undefined, where: string, warnings: string[]): ItemEntry[] | undefined {
  const raw = list(value)
  if (!raw) return undefined
  const items: ItemEntry[] = []
  let dropped = 0
  for (const entry of raw.slice(0, LIMITS.items)) {
    const id = isObject(entry) ? itemId(entry.id) : undefined
    const count = isObject(entry) ? int(entry.count, 1, 1_000_000) : undefined
    if (!isObject(entry) || id === undefined || count === undefined) {
      dropped++
      continue
    }
    items.push(compact({ id, count, ench: modifier(entry.ench), suffix: modifier(entry.suffix) }))
  }
  if (raw.length > LIMITS.items) dropped += raw.length - LIMITS.items
  if (dropped > 0) warnings.push(`${where}: dropped ${dropped} item(s) that were not valid`)
  return items
}

function section(
  value: LuaValue | undefined,
  where: string,
  warnings: string[],
): Section<ItemEntry> | undefined {
  if (value === undefined) return undefined
  const capturedAt = isObject(value) ? epoch(value.capturedAt) : undefined
  const items = isObject(value) ? itemEntries(value.items, where, warnings) : undefined
  if (capturedAt === undefined || items === undefined) {
    warnings.push(`${where}: skipped, not a valid section`)
    return undefined
  }
  return { capturedAt, items }
}

function equipped(value: LuaValue | undefined, where: string, warnings: string[]): Section<EquippedEntry> | undefined {
  if (value === undefined) return undefined
  const capturedAt = isObject(value) ? epoch(value.capturedAt) : undefined
  const raw = isObject(value) ? list(value.items) : undefined
  if (capturedAt === undefined || raw === undefined) {
    warnings.push(`${where}: skipped, not a valid section`)
    return undefined
  }
  const items: EquippedEntry[] = []
  const slots = new Set<number>()
  for (const entry of raw) {
    if (!isObject(entry)) continue
    const slot = int(entry.slot, 1, 19)
    const id = itemId(entry.id)
    if (slot === undefined || id === undefined || slots.has(slot)) continue
    slots.add(slot)
    items.push(compact({ slot, id, ench: modifier(entry.ench), suffix: modifier(entry.suffix), enchText: text(entry.enchText, 128) }))
  }
  if (items.length < raw.length) warnings.push(`${where}: dropped ${raw.length - items.length} item(s) that were not valid`)
  return { capturedAt, items: items.sort((a, b) => a.slot - b.slot) }
}

function info(value: LuaValue | undefined, where: string, warnings: string[]): Info | undefined {
  if (value === undefined) return undefined
  const capturedAt = isObject(value) ? epoch(value.capturedAt) : undefined
  if (!isObject(value) || capturedAt === undefined) {
    warnings.push(`${where}: skipped, not a valid section`)
    return undefined
  }
  return compact({
    capturedAt,
    class: text(value.class, 32),
    race: text(value.race, 32),
    faction: text(value.faction, 32),
    level: int(value.level, 1, 200),
    money: int(value.money, 0, 1e13),
    zone: text(value.zone, 128),
    guild: text(value.guild, 64),
    guildRank: text(value.guildRank, 64),
  })
}

// ── The whole file ───────────────────────────────────────────────────────────

const GUID = /^[A-Za-z0-9-]{1,64}$/

function character(guid: string, value: LuaValue, warnings: string[]): CharacterPayload | undefined {
  const where = `character ${guid}`
  if (!GUID.test(guid) || !isObject(value)) {
    warnings.push(`${where}: skipped, not a valid character entry`)
    return undefined
  }
  const name = text(value.name, 48)
  const world = text(value.world, 64)
  if (!name || !world) {
    warnings.push(`${where}: skipped, no name or world`)
    return undefined
  }
  const ruleset = RULESETS.find((r) => r === value.ruleset)
  const mail = section(value.mail, `${where} mail`, warnings)
  return compact({
    guid,
    name,
    world,
    ruleset,
    region: text(value.region, 8),
    info: info(value.info, `${where} info`, warnings),
    equipped: equipped(value.equipped, `${where} equipped`, warnings),
    bags: section(value.bags, `${where} bags`, warnings),
    bank: section(value.bank, `${where} bank`, warnings),
    mail: mail && isObject(value.mail) ? compact({ ...mail, money: int(value.mail.money, 0, 1e13) }) : undefined,
  })
}

function guild(key: string, value: LuaValue, warnings: string[]): GuildPayload | undefined {
  const where = `guild ${key}`
  const world = isObject(value) ? text(value.world, 64) : undefined
  const name = isObject(value) ? text(value.guild, 64) : undefined
  const capturedAt = isObject(value) ? epoch(value.capturedAt) : undefined
  const raw = isObject(value) ? list(value.members) : undefined
  if (!isObject(value) || !world || !name || capturedAt === undefined || !raw) {
    warnings.push(`${where}: skipped, not a valid roster`)
    return undefined
  }
  const members: Member[] = []
  for (const m of raw.slice(0, LIMITS.members)) {
    const memberName = isObject(m) ? text(m.name, 64) : undefined
    if (!isObject(m) || !memberName) continue
    const guid = text(m.guid, 64)
    members.push(
      compact({
        name: memberName,
        guid: guid && GUID.test(guid) ? guid : undefined,
        rank: text(m.rank, 64),
        rankIndex: int(m.rankIndex, 0, 20),
        level: int(m.level, 1, 200),
        class: text(m.class, 32),
        zone: text(m.zone, 128),
        note: text(m.note, 64),
        officerNote: text(m.officerNote, 64),
        online: m.online === true,
        lastOnlineHours: int(m.lastOnlineHours, 0, 1_000_000),
      }),
    )
  }
  if (members.length < raw.length) warnings.push(`${where}: dropped ${raw.length - members.length} member(s) that were not valid`)
  const capturedBy = isObject(value) ? text(value.capturedBy, 64) : undefined
  return compact({
    world,
    guild: name,
    region: text(value.region, 8),
    capturedAt,
    capturedBy: capturedBy && GUID.test(capturedBy) ? capturedBy : undefined,
    includesOffline: typeof value.includesOffline === 'boolean' ? value.includesOffline : undefined,
    members,
  })
}

function itemInfos(value: LuaValue | undefined): ItemInfo[] {
  if (!isObject(value) && !Array.isArray(value)) return []
  const entries: Array<[string, LuaValue]> = Array.isArray(value)
    ? value.map((v, i) => [String(i + 1), v])
    : Object.entries(value)
  const infos: ItemInfo[] = []
  for (const [key, entry] of entries) {
    const id = itemId(Number(key))
    const name = isObject(entry) ? text(entry.name, 128) : undefined
    if (id === undefined || !isObject(entry) || !name) continue
    infos.push(compact({ id, name, quality: int(entry.quality, 0, 10), classId: int(entry.classID, 0, 100), subclassId: int(entry.subclassID, 0, 100) }))
  }
  return infos.sort((a, b) => a.id - b.id).slice(0, LIMITS.itemInfos)
}

/** Everything uploadable in a parsed SavedVariables file. Bad entries are skipped with a warning. */
export function extract(globals: Record<string, LuaValue>): Extracted {
  const warnings: string[] = []
  const empty = (warning?: string): Extracted => ({ characters: [], guilds: [], items: [], warnings: warning ? [warning] : warnings })

  const db = globals[ADDON_GLOBAL]
  if (db === undefined) return empty(`${ADDON_GLOBAL} is not in this file`)
  if (!isObject(db)) return empty(`${ADDON_GLOBAL} is not a table`)
  if (db.schema !== ADDON_SCHEMA) {
    return empty(
      `${ADDON_GLOBAL}.schema is ${JSON.stringify(db.schema ?? null)}, this agent reads ${ADDON_SCHEMA}: update the agent or the addon`,
    )
  }

  const characters: CharacterPayload[] = []
  if (isObject(db.characters)) {
    for (const [guid, value] of Object.entries(db.characters)) {
      const c = character(guid, value, warnings)
      if (c) characters.push(c)
    }
  }
  const guilds: GuildPayload[] = []
  if (isObject(db.guilds)) {
    for (const [key, value] of Object.entries(db.guilds)) {
      const g = guild(key, value, warnings)
      if (g) guilds.push(g)
    }
  }

  characters.sort((a, b) => a.guid.localeCompare(b.guid))
  guilds.sort((a, b) => a.world.localeCompare(b.world) || a.guild.localeCompare(b.guild))
  return { characters, guilds, items: itemInfos(db.items), warnings }
}

/**
 * Requests of at most MAX_PAYLOAD_BYTES and MAX_PER_REQUEST each: characters, rosters and item
 * names are packed in that order. One character or roster bigger than that still goes, alone.
 */
export function buildPayloads(parts: Pick<Extracted, 'characters' | 'guilds' | 'items'>, agent: string): IngestPayload[] {
  type Unit = { characters?: CharacterPayload[]; guilds?: GuildPayload[]; items?: ItemInfo[] }
  const units: Unit[] = [
    ...parts.characters.map((c) => ({ characters: [c] })),
    ...parts.guilds.map((g) => ({ guilds: [g] })),
  ]
  for (let i = 0; i < parts.items.length; i += 1000) units.push({ items: parts.items.slice(i, i + 1000) })

  const payloads: IngestPayload[] = []
  const fresh = (): IngestPayload => ({ v: INGEST_VERSION, agent, characters: [], guilds: [], items: [] })
  let current = fresh()
  let size = JSON.stringify(current).length
  for (const unit of units) {
    const unitSize = JSON.stringify(unit).length
    const isEmpty = current.characters.length + current.guilds.length + current.items.length === 0
    const overCount =
      current.characters.length + (unit.characters?.length ?? 0) > MAX_PER_REQUEST.characters ||
      current.guilds.length + (unit.guilds?.length ?? 0) > MAX_PER_REQUEST.guilds ||
      current.items.length + (unit.items?.length ?? 0) > MAX_PER_REQUEST.items
    if (!isEmpty && (size + unitSize > MAX_PAYLOAD_BYTES || overCount)) {
      payloads.push(current)
      current = fresh()
      size = JSON.stringify(current).length
    }
    current.characters.push(...(unit.characters ?? []))
    current.guilds.push(...(unit.guilds ?? []))
    current.items.push(...(unit.items ?? []))
    size += unitSize
  }
  if (current.characters.length + current.guilds.length + current.items.length > 0) payloads.push(current)
  return payloads
}
