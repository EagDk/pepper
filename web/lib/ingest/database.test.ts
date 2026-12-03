import { readdirSync, readFileSync } from 'node:fs'

import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'

// The migration, in Postgres (PGlite: no Docker needed), fed by the agent's real output:
// addon fixture → sync agent → zod → wfs_ingest(). Then supabase/tests/rls.sql, unchanged.
import { parseSavedVariables } from '../../../sync-agent/src/lua'
import { extractMuster } from '../../../sync-agent/src/muster'
import { buildPayloads, extract } from '../../../sync-agent/src/payload'

import { ingestPayloadSchema, type Character, type IngestPayload, type IngestResult, type Muster } from './schema'

const supabaseDir = new URL('../../../supabase/', import.meta.url)
const readSql = (path: string) => readFileSync(new URL(path, supabaseDir), 'utf8')
const fixture = readFileSync(new URL('../../../sync-agent/test/fixtures/addon-output.lua', import.meta.url))
const musterFixture = readFileSync(new URL('../../../sync-agent/test/fixtures/guildmuster.lua', import.meta.url))

const MAIN = 'Player-91-0A1B2C3D'
const ALT = 'Player-91-0BBBBBBB'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(readSql('tests/pglite-shim.sql'))
  const migrations = readdirSync(new URL('migrations/', supabaseDir))
    .filter((file) => file.endsWith('.sql'))
    .sort()
  for (const file of migrations) await db.exec(readSql(`migrations/${file}`))
}, 60_000)

/** Every test works as its own user, so tests cannot see each other's rows. */
let users = 0
async function newUser(): Promise<string> {
  const id = `00000000-0000-0000-0000-${String(++users).padStart(12, '0')}`
  await db.query('insert into auth.users (id) values ($1)', [id])
  return id
}

/** The addon fixture, as the agent would send it. */
function fixturePayload(): IngestPayload {
  const parsed = parseSavedVariables(fixture)
  if (!parsed.ok) throw new Error(parsed.error)
  const [payload] = buildPayloads(extract(parsed.globals), 'database-test')
  return structuredClone(payload!) as IngestPayload
}

const character = (payload: IngestPayload, guid: string) => payload.characters.find((c) => c.guid === guid) as Character

/** What /api/ingest does: validate, then call wfs_ingest() as the service role. */
async function ingest(userId: string, payload: unknown): Promise<IngestResult> {
  const valid = ingestPayloadSchema.parse(payload)
  await db.exec('set role service_role')
  try {
    const { rows } = await db.query<{ result: IngestResult }>('select public.wfs_ingest($1, $2::jsonb) as result', [
      userId,
      JSON.stringify(valid),
    ])
    return rows[0]!.result
  } finally {
    await db.exec('reset role')
  }
}

/** The Guild-Muster fixture, as the agent would extract it. */
function fixtureMusters(): Muster[] {
  const parsed = parseSavedVariables(musterFixture)
  if (!parsed.ok) throw new Error(parsed.error)
  return structuredClone(extractMuster(parsed.globals).musters) as Muster[]
}

/** What /api/ingest does with `musters`: validate, then wfs_ingest_muster() as the service role. */
async function ingestMusters(userId: string, musters: Muster[]): Promise<{ stored: number; unchanged: number }> {
  const valid = ingestPayloadSchema.parse({ v: 1, characters: [], guilds: [], items: [], musters })
  await db.exec('set role service_role')
  try {
    const { rows } = await db.query<{ result: { stored: number; unchanged: number } }>(
      'select public.wfs_ingest_muster($1, $2::jsonb) as result',
      [userId, JSON.stringify(valid.musters)],
    )
    return rows[0]!.result
  } finally {
    await db.exec('reset role')
  }
}

async function rows<T>(query: string, params: unknown[]): Promise<T[]> {
  return (await db.query<T>(query, params)).rows
}

const items = (userId: string, guid: string, location: string) =>
  rows<{ item_id: number; count: number }>(
    `select i.item_id, i.count from wfs_inventory_items i join wfs_characters c on c.id = i.character_id
     where c.user_id = $1 and c.guid = $2 and i.location = $3 order by i.item_id`,
    [userId, guid, location],
  )

describe('wfs_ingest', () => {
  it('stores the addon fixture, then nothing when the same file comes again', async () => {
    const user = await newUser()
    const payload = fixturePayload()

    expect(await ingest(user, payload)).toEqual({
      characters: 2,
      sections: { stored: 10, unchanged: 0 },
      rosters: { stored: 1, unchanged: 0 },
      items: payload.items.length,
    })
    const count = async () =>
      (await rows<{ n: number }>('select count(*)::int as n from wfs_inventory_items where user_id = $1', [user]))[0]!.n
    expect(await count()).toBe(12)

    expect(await ingest(user, payload)).toEqual({
      characters: 2,
      sections: { stored: 0, unchanged: 10 },
      rosters: { stored: 0, unchanged: 1 },
      items: 0,
    })
    expect(await count()).toBe(12)
  })

  it('never lets an older section overwrite a newer one', async () => {
    const user = await newUser()
    await ingest(user, fixturePayload())

    const older = fixturePayload()
    const bags = character(older, MAIN).bags!
    bags.capturedAt -= 60
    bags.items = [{ id: 1, count: 1 }]
    const result = await ingest(user, older)

    expect(result.sections.stored).toBe(0)
    expect((await items(user, MAIN, 'bags')).map((i) => i.item_id)).toEqual([13444, 13512, 20749])
  })

  it('replaces a section as a whole when a newer one arrives', async () => {
    const user = await newUser()
    await ingest(user, fixturePayload())

    const newer = fixturePayload()
    const bags = character(newer, MAIN).bags!
    bags.capturedAt += 60
    bags.items = [{ id: 13444, count: 1 }]
    expect((await ingest(user, newer)).sections).toEqual({ stored: 1, unchanged: 9 })
    expect(await items(user, MAIN, 'bags')).toEqual([{ item_id: 13444, count: 1 }])
    // The other sections are untouched.
    expect(await items(user, MAIN, 'bank')).toHaveLength(2)
  })

  it('takes a new name with newer info, keeps history, and ignores a stale rename', async () => {
    const user = await newUser()
    await ingest(user, fixturePayload())

    const renamed = fixturePayload()
    const main = character(renamed, MAIN)
    main.name = 'Origami Whale'
    main.info!.capturedAt += 3600
    main.info!.level = 60
    main.info!.money = 2_000_000
    await ingest(user, renamed)

    const stale = fixturePayload()
    character(stale, MAIN).name = 'Old Name'
    await ingest(user, stale)

    const [stored] = await rows<{ name: string; money: number }>(
      `select name, (info->>'money')::bigint as money from wfs_characters where user_id = $1 and guid = $2`,
      [user, MAIN],
    )
    expect(stored).toEqual({ name: 'Origami Whale', money: 2_000_000 })
    const history = await rows<{ money: number }>(
      `select h.money from wfs_character_history h join wfs_characters c on c.id = h.character_id
       where c.user_id = $1 and c.guid = $2 order by h.captured_at`,
      [user, MAIN],
    )
    expect(history.map((h) => Number(h.money))).toEqual([1_234_567, 2_000_000])
  })

  it('keeps equipped slots, enchants and mail gold', async () => {
    const user = await newUser()
    await ingest(user, fixturePayload())

    const equipped = await rows(
      `select i.slot, i.item_id, i.enchant_id, i.enchant_text from wfs_inventory_items i
       join wfs_characters c on c.id = i.character_id
       where c.user_id = $1 and c.guid = $2 and i.location = 'equipped' order by i.slot`,
      [user, MAIN],
    )
    expect(equipped).toEqual([
      { slot: 1, item_id: 16900, enchant_id: null, enchant_text: null },
      { slot: 5, item_id: 16897, enchant_id: 1891, enchant_text: '+4 All Stats' },
      { slot: 16, item_id: 19019, enchant_id: 2504, enchant_text: '+30 Spell Power' },
    ])
    const mail = await rows<{ guid: string; money: number }>(
      `select c.guid, s.money from wfs_inventory_sections s join wfs_characters c on c.id = s.character_id
       where c.user_id = $1 and s.location = 'mail' order by c.guid`,
      [user],
    )
    expect(mail.map((m) => [m.guid, Number(m.money)])).toEqual([
      [MAIN, 5000],
      [ALT, 0],
    ])
  })

  it('replaces a roster only with a newer one', async () => {
    const user = await newUser()
    await ingest(user, fixturePayload())

    const newer = fixturePayload()
    newer.guilds[0]!.capturedAt += 60
    newer.guilds[0]!.members = [{ name: 'Only One', online: false }]
    expect((await ingest(user, newer)).rosters).toEqual({ stored: 1, unchanged: 0 })

    const older = fixturePayload()
    expect((await ingest(user, older)).rosters).toEqual({ stored: 0, unchanged: 1 })

    const members = await rows<{ name: string }>(
      `select m.name from wfs_guild_members m join wfs_guild_rosters r on r.id = m.roster_id
       where r.user_id = $1 order by m.position`,
      [user],
    )
    expect(members).toEqual([{ name: 'Only One' }])
  })

  it('splits the stockpile by character role and by location', async () => {
    const user = await newUser()
    await ingest(user, fixturePayload())
    await db.query(`update wfs_characters set role = 'main' where user_id = $1 and guid = $2`, [user, MAIN])
    await db.query(`update wfs_characters set role = 'bank_alt' where user_id = $1 and guid = $2`, [user, ALT])

    const [potions] = await rows(
      `select total, on_main, on_bank_alt, on_others, in_bags, in_bank, in_mail
       from wfs_stockpile where user_id = $1 and item_id = 13444`,
      [user],
    )
    expect(potions).toEqual({ total: 110, on_main: 50, on_bank_alt: 60, on_others: 0, in_bags: 80, in_bank: 20, in_mail: 10 })
    // Equipped gear is not stock.
    expect(await rows(`select 1 from wfs_stockpile where user_id = $1 and item_id = 16897`, [user])).toEqual([])
  })

  it('refuses a payload of another version', async () => {
    const user = await newUser()
    await db.exec('set role service_role')
    try {
      await expect(db.query(`select public.wfs_ingest($1, '{"v":2}'::jsonb)`, [user])).rejects.toThrow(/unsupported payload version/)
    } finally {
      await db.exec('reset role')
    }
  })
})

describe('wfs_ingest_muster', () => {
  const members = (userId: string) =>
    rows<Record<string, unknown>>(
      `select m.member_key, m.name, m.role, m.flex, m.ready, m.is_main, m.main_name, m.attuned, m.verified, m.professions,
              m.gear, m.gear_at
       from wfs_muster_members m join wfs_muster_guilds g on g.id = m.muster_id
       where g.user_id = $1 order by m.member_key`,
      [userId],
    )

  it('stores the profiles, then nothing when the same file comes again', async () => {
    const user = await newUser()
    expect(await ingestMusters(user, fixtureMusters())).toEqual({ stored: 1, unchanged: 0 })
    expect(await ingestMusters(user, fixtureMusters())).toEqual({ stored: 0, unchanged: 1 })

    const stored = await members(user)
    expect(stored.map((m) => m.member_key)).toEqual([
      'bibo hairyfoot',
      'bibo stonehand',
      'mira dawnfield',
      'mira oldmain',
      'mira twoboxer',
      'no name',
      'toby flint',
    ])
    const byKey = (key: string) => stored.find((m) => m.member_key === key)
    expect(byKey('mira dawnfield')).toEqual({
      member_key: 'mira dawnfield',
      name: 'Mira Dawnfield',
      role: 'healer',
      flex: 'ranged',
      ready: true,
      is_main: true,
      main_name: null,
      attuned: ['onyxia'],
      verified: ['onyxia'],
      professions: [
        { name: 'Enchanting', skill: 300, max: 300 },
        { name: 'Tailoring', skill: 289, max: 300 },
        { name: 'Cooking', skill: 150, max: 150 },
      ],
      gear: [
        { slot: 1, id: 16921 },
        { slot: 5, id: 16923, ench: 1891 },
        { slot: 15, id: 16926 },
        { slot: 16, id: 18608, ench: 2504 },
      ],
      gear_at: new Date(1796281000 * 1000),
    })
    expect(byKey('mira twoboxer')).toMatchObject({ name: 'Mira Twoboxer', is_main: false, main_name: 'Mira Dawnfield', attuned: [], verified: [] })
    // Two members whose saved name is the same first word: both stored, each under its own key.
    expect(byKey('bibo hairyfoot')).toMatchObject({ name: 'Bibo', role: 'ranged', flex: 'tank', ready: true })
    expect(byKey('bibo stonehand')).toMatchObject({ name: 'Bibo', role: null })
    // Flex as saved, even when it repeats the main role.
    expect(byKey('toby flint')).toMatchObject({ role: 'melee', flex: 'melee' })
  })

  it('refuses two profiles with one key, in zod and in Postgres', async () => {
    const twice = fixtureMusters()
    twice[0]!.members.push({ ...twice[0]!.members[0]! })
    expect(ingestPayloadSchema.safeParse({ v: 1, characters: [], guilds: [], items: [], musters: twice }).success).toBe(false)

    const user = await newUser()
    await db.exec('set role service_role')
    try {
      await expect(db.query('select public.wfs_ingest_muster($1, $2::jsonb)', [user, JSON.stringify(twice)])).rejects.toThrow(
        /wfs_muster_members_pkey/,
      )
    } finally {
      await db.exec('reset role')
    }
  })

  it('replaces a guild\'s profiles only with a later save', async () => {
    const user = await newUser()
    await ingestMusters(user, fixtureMusters())

    const newer = fixtureMusters()
    newer[0]!.capturedAt += 60
    newer[0]!.members = [
      { key: 'only one', name: 'Only One', ready: true, main: true, attuned: [], verified: [], professions: [], gear: [] },
    ]
    expect(await ingestMusters(user, newer)).toEqual({ stored: 1, unchanged: 0 })
    expect(await ingestMusters(user, fixtureMusters())).toEqual({ stored: 0, unchanged: 1 })
    expect((await members(user)).map((m) => m.name)).toEqual(['Only One'])
  })

  it('refuses a verified attunement that is not attuned, in zod and in Postgres', async () => {
    const bad = fixtureMusters()
    bad[0]!.members[0]!.verified = ['hyjal']
    expect(ingestPayloadSchema.safeParse({ v: 1, characters: [], guilds: [], items: [], musters: bad }).success).toBe(false)

    const user = await newUser()
    await db.exec('set role service_role')
    try {
      await expect(db.query('select public.wfs_ingest_muster($1, $2::jsonb)', [user, JSON.stringify(bad)])).rejects.toThrow(/verified/)
    } finally {
      await db.exec('reset role')
    }
  })
})

describe('supabase/tests/rls.sql', () => {
  it('passes', async () => {
    // Every failed check raises; the script rolls itself back.
    const results = await db.exec(readSql('tests/rls.sql'))
    const last = results.findLast((r) => r.rows.length > 0)
    expect(last?.rows[0]).toEqual({ result: 'rls.sql: all checks passed' })
  })
})
