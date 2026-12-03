import { z } from 'zod'

// The ingest contract: what the sync agent sends to POST /api/ingest.
// The agent's side lives in sync-agent/src/payload.ts. Change both together, and bump `v`
// for anything an older agent would send differently.

export const INGEST_VERSION = 1
export const MAX_SNAPSHOTS = 500
export const MAX_BODY_BYTES = 1_000_000

/** Epoch seconds between 2001 and 2100: rejects milliseconds and garbage clocks alike. */
const epochSeconds = z.number().int().min(1_000_000_000).max(4_102_444_800)

/** Equipment by inventory slot (1–19), as item ids. */
const equipment = z.record(z.string().regex(/^(?:[1-9]|1[0-9])$/), z.number().int().positive())

export const snapshotDataSchema = z.object({
  class: z.string().max(32).optional(),
  race: z.string().max(32).optional(),
  faction: z.string().max(32).optional(),
  level: z.number().int().min(1).max(200).optional(),
  /** Copper. */
  money: z.number().int().min(0).max(1e13).optional(),
  zone: z.string().max(128).optional(),
  guild: z.string().max(64).optional(),
  guildRank: z.string().max(64).optional(),
  equipment: equipment.optional(),
})

export const snapshotSchema = z.object({
  realm: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(32),
  capturedAt: epochSeconds,
  data: snapshotDataSchema,
})

export const ingestPayloadSchema = z.object({
  v: z.literal(INGEST_VERSION),
  agent: z.string().max(64).optional(),
  snapshots: z.array(snapshotSchema).max(MAX_SNAPSHOTS),
})

export type SnapshotData = z.infer<typeof snapshotDataSchema>
export type Snapshot = z.infer<typeof snapshotSchema>
export type IngestPayload = z.infer<typeof ingestPayloadSchema>

/** Rows for wfs_snapshots, without duplicates inside the payload itself. */
export function toSnapshotRows(userId: string, snapshots: Snapshot[]) {
  const seen = new Set<string>()
  const rows = []
  for (const s of snapshots) {
    const key = `${s.realm}\u0000${s.name}\u0000${s.capturedAt}`
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({
      user_id: userId,
      realm: s.realm,
      name: s.name,
      captured_at: new Date(s.capturedAt * 1000).toISOString(),
      data: s.data,
    })
  }
  return rows
}
