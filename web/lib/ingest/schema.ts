import { z } from 'zod'

// The ingest contract, v1: what the sync agent sends to POST /api/ingest. This file is the
// authority. The agent's side is sync-agent/src/payload.ts, the addon's is
// addon/Pepper/Core.lua, and the database's is wfs_ingest() in supabase/migrations.
// contract.test.ts checks all of them on the addon's own output. Change them together, and
// bump `v` for anything an older agent would send differently.

export const INGEST_VERSION = 1
export const MAX_BODY_BYTES = 2_000_000
/** Per request. The agent splits uploads to stay within these. */
export const MAX_PER_REQUEST = { characters: 200, guilds: 50, items: 20_000 } as const
export const MAX_SECTION_ITEMS = 2000
export const MAX_MEMBERS = 2000

export const RULESETS = ['normal', 'pvp', 'rp', 'rppvp', 'hardcore'] as const
export const LOCATIONS = ['equipped', 'bags', 'bank', 'mail'] as const
export type Location = (typeof LOCATIONS)[number]

/** Epoch seconds between 2001 and 2100: rejects milliseconds and garbage clocks alike. */
const epochSeconds = z.number().int().min(1_000_000_000).max(4_102_444_800)
const INT32 = 2_147_483_647
const itemId = z.number().int().min(1).max(INT32)
/** Enchant and suffix ids. Zero means none, so it is left out; suffixes can be negative. */
const modifier = z
  .number()
  .int()
  .min(-INT32)
  .max(INT32)
  .refine((n) => n !== 0, 'zero means none: leave it out')
const text = (max: number) => z.string().trim().min(1).max(max)
const guid = z.string().regex(/^[A-Za-z0-9-]{1,64}$/)
const copper = z.number().int().min(0).max(1e13)

const itemEntry = z.object({
  id: itemId,
  count: z.number().int().min(1).max(1_000_000),
  ench: modifier.optional(),
  suffix: modifier.optional(),
})

const equippedEntry = z.object({
  slot: z.number().int().min(1).max(19),
  id: itemId,
  ench: modifier.optional(),
  suffix: modifier.optional(),
  /** The tooltip's enchant line, e.g. "+30 Spell Power". */
  enchText: text(128).optional(),
})

const section = z.object({
  capturedAt: epochSeconds,
  items: z.array(itemEntry).max(MAX_SECTION_ITEMS),
})

const equippedSection = z.object({
  capturedAt: epochSeconds,
  items: z
    .array(equippedEntry)
    .max(19)
    .refine((items) => new Set(items.map((i) => i.slot)).size === items.length, 'one item per slot'),
})

/** A character's `info` as stored in wfs_characters.info (without its capture time). */
export const infoSchema = z.object({
  class: text(32).optional(),
  race: text(32).optional(),
  faction: text(32).optional(),
  level: z.number().int().min(1).max(200).optional(),
  money: copper.optional(),
  zone: text(128).optional(),
  guild: text(64).optional(),
  guildRank: text(64).optional(),
})

export const characterSchema = z.object({
  /** The game's player GUID: the key, since Forever's realm names are empty. */
  guid,
  name: text(48),
  /** The realm, or on Forever the ruleset standing in for it ("PvE", "Hardcore"…). */
  world: text(64),
  ruleset: z.enum(RULESETS).optional(),
  region: text(8).optional(),
  info: infoSchema.extend({ capturedAt: epochSeconds }).optional(),
  equipped: equippedSection.optional(),
  bags: section.optional(),
  bank: section.optional(),
  mail: section.extend({ money: copper.optional() }).optional(),
})

const member = z.object({
  name: text(64),
  guid: guid.optional(),
  rank: text(64).optional(),
  rankIndex: z.number().int().min(0).max(20).optional(),
  level: z.number().int().min(1).max(200).optional(),
  class: text(32).optional(),
  zone: text(128).optional(),
  note: text(64).optional(),
  officerNote: text(64).optional(),
  online: z.boolean(),
  lastOnlineHours: z.number().int().min(0).max(1_000_000).optional(),
})

export const guildSchema = z.object({
  world: text(64),
  guild: text(64),
  region: text(8).optional(),
  capturedAt: epochSeconds,
  /** The GUID of the character that saw this roster. */
  capturedBy: guid.optional(),
  includesOffline: z.boolean().optional(),
  members: z.array(member).max(MAX_MEMBERS),
})

const itemInfo = z.object({
  id: itemId,
  name: text(128),
  quality: z.number().int().min(0).max(10).optional(),
  classId: z.number().int().min(0).max(100).optional(),
  subclassId: z.number().int().min(0).max(100).optional(),
})

export const ingestPayloadSchema = z.object({
  v: z.literal(INGEST_VERSION),
  agent: z.string().max(64).optional(),
  characters: z.array(characterSchema).max(MAX_PER_REQUEST.characters),
  guilds: z.array(guildSchema).max(MAX_PER_REQUEST.guilds),
  items: z.array(itemInfo).max(MAX_PER_REQUEST.items),
})

export type Info = z.infer<typeof infoSchema>
export type Character = z.infer<typeof characterSchema>
export type Guild = z.infer<typeof guildSchema>
export type IngestPayload = z.infer<typeof ingestPayloadSchema>

/** What wfs_ingest() reports, and /api/ingest returns. */
export const ingestResultSchema = z.object({
  characters: z.number().int(),
  sections: z.object({ stored: z.number().int(), unchanged: z.number().int() }),
  rosters: z.object({ stored: z.number().int(), unchanged: z.number().int() }),
  items: z.number().int(),
})

export type IngestResult = z.infer<typeof ingestResultSchema>

/** A stored info block, read defensively: a row written by an older contract still renders. */
export function readInfo(value: unknown): Info {
  const parsed = infoSchema.safeParse(value)
  return parsed.success ? parsed.data : {}
}
