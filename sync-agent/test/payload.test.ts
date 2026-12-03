import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { parseSavedVariables, type LuaValue } from '../src/lua.js'
import { buildPayloads, extract, MAX_PAYLOAD_BYTES, MAX_PER_REQUEST, type CharacterPayload } from '../src/payload.js'

function globalsOf(source: string | Uint8Array): Record<string, LuaValue> {
  const result = parseSavedVariables(source)
  if (!result.ok) throw new Error(result.error)
  return result.globals
}

// Pepper's own output, written by addon/tests/run.py: a main and a bank alt.
const fixture = readFileSync(new URL('./fixtures/addon-output.lua', import.meta.url))
const MAIN = 'Player-91-0A1B2C3D'
const ALT = 'Player-91-0BBBBBBB'

/** A PepperDB file around one character entry, for edge cases. */
const one = (entry: string, extra = '') =>
  `PepperDB = { schema = 1, characters = { ["${MAIN}"] = ${entry} }, ${extra} }`

describe('extract: the addon fixture', () => {
  const { characters, guilds, items, warnings } = extract(globalsOf(fixture))
  const main = characters.find((c) => c.guid === MAIN)!
  const alt = characters.find((c) => c.guid === ALT)!

  it('reads both characters with Forever identities, and no warnings', () => {
    expect(warnings).toEqual([])
    expect(characters.map((c) => [c.guid, c.name, c.world, c.ruleset, c.region])).toEqual([
      [MAIN, 'Origami Dolphin', 'PvE', 'normal', 'US'],
      [ALT, 'Pocket Change', 'PvE', 'normal', 'US'],
    ])
  })

  it('keeps each section with its own capture time', () => {
    expect(main.info).toMatchObject({ capturedAt: 1796281805, class: 'DRUID', level: 60, money: 1234567, guild: 'DGG' })
    expect(main.bags?.items).toEqual([
      { id: 13444, count: 20 },
      { id: 13512, count: 1 },
      { id: 20749, count: 2 },
    ])
    expect(main.bank?.items).toEqual([
      { id: 13444, count: 20 },
      { id: 13511, count: 3 },
    ])
    expect(main.mail).toEqual({ capturedAt: 1796281805, items: [{ id: 13444, count: 10 }], money: 5000 })
    expect(alt.info?.capturedAt).toBe(1796290000)
  })

  it('reads equipped gear by slot, with enchants', () => {
    expect(main.equipped?.items).toEqual([
      { slot: 1, id: 16900 },
      { slot: 5, id: 16897, ench: 1891, enchText: '+4 All Stats' },
      { slot: 16, id: 19019, ench: 2504, enchText: '+30 Spell Power' },
    ])
  })

  it('turns an empty Lua table into an empty list', () => {
    expect(alt.mail).toEqual({ capturedAt: 1796290000, items: [], money: 0 })
    expect(alt.equipped?.items).toEqual([])
  })

  it('reads the roster', () => {
    expect(guilds).toHaveLength(1)
    const [g] = guilds
    expect(g).toMatchObject({ world: 'PvE', guild: 'DGG', region: 'US', capturedBy: MAIN, includesOffline: true })
    expect(g!.members).toEqual([
      { name: 'Origami Dolphin', guid: MAIN, rank: 'Member', rankIndex: 3, level: 60, class: 'DRUID', zone: 'Orgrimmar', note: 'tank', online: true },
      { name: 'Mira Dawnfield', guid: 'Player-91-00000002', rank: 'Officer', rankIndex: 1, level: 60, class: 'PRIEST', zone: 'Ironforge', online: false, lastOnlineHours: 53 },
      { name: 'Hidden Name', rank: 'Member', rankIndex: 3, level: 55, class: 'MAGE', online: false },
    ])
  })

  it('reads item names', () => {
    expect(items.find((i) => i.id === 13444)).toEqual({ id: 13444, name: 'Item 13444', quality: 1, classId: 0, subclassId: 1 })
  })

  it('is deterministic, so an unchanged file builds the same payload', () => {
    expect(extract(globalsOf(fixture))).toEqual(extract(globalsOf(fixture)))
  })
})

describe('extract: edge cases', () => {
  it('reports a file without PepperDB', () => {
    const result = extract(globalsOf('OtherAddonDB = {}'))
    expect(result.characters).toEqual([])
    expect(result.warnings[0]).toMatch(/not in this file/)
  })

  it('refuses a schema it does not know', () => {
    const result = extract(globalsOf('PepperDB = { schema = 2, characters = {} }'))
    expect(result.characters).toEqual([])
    expect(result.warnings[0]).toMatch(/schema is 2/)
  })

  it('handles a non-table PepperDB, and one with nothing yet', () => {
    expect(extract(globalsOf('PepperDB = 5')).warnings[0]).toMatch(/not a table/)
    expect(extract(globalsOf('PepperDB = { schema = 1 }'))).toEqual({ characters: [], guilds: [], items: [], warnings: [] })
  })

  it('skips a character without a name or world', () => {
    const { characters, warnings } = extract(globalsOf(one('{ name = "X" }')))
    expect(characters).toEqual([])
    expect(warnings[0]).toMatch(/no name or world/)
  })

  it('skips a bad guid', () => {
    const source = 'PepperDB = { schema = 1, characters = { ["bad guid!"] = { name = "A", world = "PvE" } } }'
    expect(extract(globalsOf(source)).characters).toEqual([])
  })

  it('drops a section without a capture time, keeps the others', () => {
    const { characters, warnings } = extract(
      globalsOf(one('{ name = "A", world = "PvE", bags = { items = {} }, bank = { capturedAt = 1796281805, items = {} } }')),
    )
    const c = characters[0] as CharacterPayload
    expect(c.bags).toBeUndefined()
    expect(c.bank).toEqual({ capturedAt: 1796281805, items: [] })
    expect(warnings[0]).toMatch(/bags: skipped/)
  })

  it('drops invalid items inside a section, with a warning', () => {
    const { characters, warnings } = extract(
      globalsOf(one(`{ name = "A", world = "PvE", bags = { capturedAt = 1796281805, items = {
        { id = 1, count = 2 }, { id = 0, count = 1 }, { id = 3, count = 1.5 }, { id = 4 }, "junk",
        { id = 5, count = 1, ench = 0, suffix = -12 },
      } } }`)),
    )
    expect(characters[0]!.bags?.items).toEqual([{ id: 1, count: 2 }, { id: 5, count: 1, suffix: -12 }])
    expect(warnings[0]).toMatch(/dropped 4 item/)
  })

  it('rejects millisecond capture times', () => {
    const { characters } = extract(globalsOf(one('{ name = "A", world = "PvE", info = { capturedAt = 1796281805000 } }')))
    expect(characters[0]!.info).toBeUndefined()
  })

  it('drops out-of-range info fields instead of sending them', () => {
    const { characters } = extract(
      globalsOf(one(`{ name = "A", world = "PvE", info = { capturedAt = 1796281805, level = 999, money = -5,
        class = "${'X'.repeat(40)}", zone = "  Elwynn Forest  " } }`)),
    )
    expect(characters[0]!.info).toEqual({ capturedAt: 1796281805, zone: 'Elwynn Forest' })
  })

  it('ignores an unknown ruleset and duplicate equipped slots', () => {
    const { characters } = extract(
      globalsOf(one(`{ name = "A", world = "PvE", ruleset = "weird", equipped = { capturedAt = 1796281805, items = {
        { slot = 1, id = 10 }, { slot = 1, id = 11 }, { slot = 20, id = 12 } } } }`)),
    )
    expect(characters[0]!.ruleset).toBeUndefined()
    expect(characters[0]!.equipped?.items).toEqual([{ slot: 1, id: 10 }])
  })

  it('skips a roster without members or a capture time', () => {
    const { guilds, warnings } = extract(
      globalsOf('PepperDB = { schema = 1, guilds = { ["PvE/X"] = { world = "PvE", guild = "X", members = {} } } }'),
    )
    expect(guilds).toEqual([])
    expect(warnings[0]).toMatch(/not a valid roster/)
  })
})

describe('buildPayloads', () => {
  const parts = extract(globalsOf(fixture))

  it('sends everything in one request when it fits', () => {
    const payloads = buildPayloads(parts, 'test')
    expect(payloads).toHaveLength(1)
    expect(payloads[0]).toMatchObject({ v: 1, agent: 'test' })
    expect(payloads[0]!.characters).toHaveLength(2)
    expect(payloads[0]!.guilds).toHaveLength(1)
  })

  it('splits by size, never splitting a character', () => {
    const big: CharacterPayload = {
      guid: MAIN,
      name: 'A',
      world: 'PvE',
      bags: { capturedAt: 1796281805, items: Array.from({ length: 2000 }, (_, i) => ({ id: i + 1, count: 1_000_000, ench: 123456, suffix: -123456 })) },
    }
    const characters = Array.from({ length: 20 }, (_, i) => ({ ...big, guid: `Player-1-${i}` }))
    const payloads = buildPayloads({ characters, guilds: [], items: [] }, 'test')
    expect(payloads.length).toBeGreaterThan(1)
    for (const p of payloads) expect(JSON.stringify(p).length).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES)
    expect(payloads.flatMap((p) => p.characters.map((c) => c.guid))).toEqual(characters.map((c) => c.guid))
  })

  it('splits by count too', () => {
    const characters = Array.from({ length: MAX_PER_REQUEST.characters + 1 }, (_, i) => ({ guid: `Player-1-${i}`, name: 'A', world: 'PvE' }))
    const payloads = buildPayloads({ characters, guilds: [], items: [] }, 'test')
    expect(payloads.map((p) => p.characters.length)).toEqual([MAX_PER_REQUEST.characters, 1])
  })

  it('sends nothing for nothing', () => {
    expect(buildPayloads({ characters: [], guilds: [], items: [] }, 'test')).toEqual([])
  })
})
