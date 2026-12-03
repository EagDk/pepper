import type { LuaValue } from './lua.js'

// The agent's half of the ingest contract. The server's half, which is the authority, is
// web/lib/ingest/schema.ts. Change both together, and bump INGEST_VERSION for anything an
// older server would read differently.
//
// The limits below repeat the server's, so the agent drops a bad field here (with a warning)
// instead of having the whole upload refused there.

export const INGEST_VERSION = 1
export const MAX_SNAPSHOTS_PER_REQUEST = 500
/** The SavedVariables global the addon writes. */
export const ADDON_GLOBAL = 'WowForeverSyncDB'
/** The addon's data layout this agent understands (WowForeverSyncDB.schema). */
export const ADDON_SCHEMA = 1

export interface SnapshotData {
  class?: string
  race?: string
  faction?: string
  level?: number
  /** Copper. */
  money?: number
  zone?: string
  guild?: string
  guildRank?: string
  /** Item id by inventory slot ("1"–"19"). */
  equipment?: Record<string, number>
}

export interface Snapshot {
  realm: string
  name: string
  /** Epoch seconds. */
  capturedAt: number
  data: SnapshotData
}

export interface IngestPayload {
  v: typeof INGEST_VERSION
  agent: string
  snapshots: Snapshot[]
}

export interface Extracted {
  snapshots: Snapshot[]
  warnings: string[]
}

const MIN_EPOCH = 1_000_000_000
const MAX_EPOCH = 4_102_444_800

type LuaObject = { [key: string]: LuaValue }

const isObject = (value: LuaValue | undefined): value is LuaObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

function text(value: LuaValue | undefined, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length >= 1 && trimmed.length <= max ? trimmed : undefined
}

/**
 * Equipment as the addon saves it: item ids keyed by slot. A character with slots 1..n all
 * filled comes out of the Lua parser as an array, so both shapes are accepted.
 */
function equipment(value: LuaValue | undefined): Record<string, number> | undefined {
  let pairs: Array<[string, LuaValue]>
  if (Array.isArray(value)) pairs = value.map((item, index) => [String(index + 1), item])
  else if (isObject(value)) pairs = Object.entries(value)
  else return undefined

  const result: Record<string, number> = {}
  for (const [slot, item] of pairs) {
    if (/^(?:[1-9]|1[0-9])$/.test(slot) && isInt(item, 1, Number.MAX_SAFE_INTEGER)) {
      result[slot] = item
    }
  }
  return Object.keys(result).length > 0 ? result : undefined
}

function snapshotData(entry: LuaObject): SnapshotData {
  const data: SnapshotData = {}
  const set = <K extends keyof SnapshotData>(key: K, value: SnapshotData[K] | undefined) => {
    if (value !== undefined) data[key] = value
  }
  set('class', text(entry.class, 32))
  set('race', text(entry.race, 32))
  set('faction', text(entry.faction, 32))
  set('level', isInt(entry.level, 1, 200) ? entry.level : undefined)
  set('money', isInt(entry.money, 0, 1e13) ? entry.money : undefined)
  set('zone', text(entry.zone, 128))
  set('guild', text(entry.guild, 64))
  set('guildRank', text(entry.guildRank, 64))
  set('equipment', equipment(entry.equipment))
  return data
}

/** The snapshots in a parsed SavedVariables file. Bad entries are skipped with a warning. */
export function extractSnapshots(globals: Record<string, LuaValue>): Extracted {
  const warnings: string[] = []
  const snapshots: Snapshot[] = []

  const db = globals[ADDON_GLOBAL]
  if (db === undefined) return { snapshots, warnings: [`${ADDON_GLOBAL} is not in this file`] }
  if (!isObject(db)) return { snapshots, warnings: [`${ADDON_GLOBAL} is not a table`] }
  if (db.schema !== ADDON_SCHEMA) {
    return {
      snapshots,
      warnings: [
        `${ADDON_GLOBAL}.schema is ${JSON.stringify(db.schema ?? null)}, this agent reads ${ADDON_SCHEMA}: update the agent or the addon`,
      ],
    }
  }

  const characters = db.characters
  if (characters === undefined) return { snapshots, warnings }
  if (!isObject(characters)) return { snapshots, warnings: [`${ADDON_GLOBAL}.characters is not a table`] }

  for (const [realmKey, byName] of Object.entries(characters)) {
    const realm = text(realmKey, 64)
    if (!realm || !isObject(byName)) {
      warnings.push(`skipped realm ${JSON.stringify(realmKey)}: not a valid realm entry`)
      continue
    }
    for (const [nameKey, entry] of Object.entries(byName)) {
      const name = text(nameKey, 32)
      const where = `${realmKey}/${nameKey}`
      if (!name || !isObject(entry)) {
        warnings.push(`skipped ${where}: not a valid character entry`)
        continue
      }
      if (!isInt(entry.capturedAt, MIN_EPOCH, MAX_EPOCH)) {
        warnings.push(`skipped ${where}: capturedAt is missing or not epoch seconds`)
        continue
      }
      snapshots.push({ realm, name, capturedAt: entry.capturedAt, data: snapshotData(entry) })
    }
  }

  snapshots.sort(
    (a, b) => a.realm.localeCompare(b.realm) || a.name.localeCompare(b.name) || a.capturedAt - b.capturedAt,
  )
  return { snapshots, warnings }
}

/** Payloads of at most MAX_SNAPSHOTS_PER_REQUEST snapshots each. */
export function buildPayloads(snapshots: Snapshot[], agent: string): IngestPayload[] {
  const payloads: IngestPayload[] = []
  for (let i = 0; i < snapshots.length; i += MAX_SNAPSHOTS_PER_REQUEST) {
    payloads.push({ v: INGEST_VERSION, agent, snapshots: snapshots.slice(i, i + MAX_SNAPSHOTS_PER_REQUEST) })
  }
  return payloads
}
