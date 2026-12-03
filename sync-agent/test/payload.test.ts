import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { parseSavedVariables, type LuaValue } from '../src/lua.js'
import { buildPayloads, extractSnapshots, MAX_SNAPSHOTS_PER_REQUEST } from '../src/payload.js'

function globalsOf(source: string | Uint8Array): Record<string, LuaValue> {
  const result = parseSavedVariables(source)
  if (!result.ok) throw new Error(result.error)
  return result.globals
}

const fixture = readFileSync(new URL('./fixtures/addon-output.lua', import.meta.url))

describe('extractSnapshots', () => {
  it('reads every character in the fixture', () => {
    const { snapshots, warnings } = extractSnapshots(globalsOf(fixture))
    expect(warnings).toEqual([])
    expect(snapshots.map((s) => `${s.realm}/${s.name}`)).toEqual(['Camelot/Åsa', 'Camelot/Origami'])
    const origami = snapshots.find((s) => s.name === 'Origami')!
    expect(origami).toEqual({
      realm: 'Camelot',
      name: 'Origami',
      capturedAt: 1796281805,
      data: {
        class: 'DRUID',
        race: 'Tauren',
        faction: 'Horde',
        level: 60,
        money: 1234567,
        zone: 'Thunder Bluff',
        guild: 'DGG',
        guildRank: 'Member',
        equipment: { '1': 16900, '3': 16902, '16': 19019 },
      },
    })
  })

  it('turns array-shaped equipment into slots', () => {
    const { snapshots } = extractSnapshots(globalsOf(fixture))
    expect(snapshots.find((s) => s.name === 'Åsa')!.data.equipment).toEqual({ '1': 2575, '2': 2576, '3': 2577 })
  })

  it('is deterministic, so an unchanged file builds the same payload', () => {
    expect(extractSnapshots(globalsOf(fixture))).toEqual(extractSnapshots(globalsOf(fixture)))
  })

  it('reports a file without the addon global', () => {
    const { snapshots, warnings } = extractSnapshots(globalsOf('OtherAddonDB = {}'))
    expect(snapshots).toEqual([])
    expect(warnings[0]).toMatch(/not in this file/)
  })

  it('refuses an addon schema it does not know', () => {
    const { snapshots, warnings } = extractSnapshots(globalsOf('WowForeverSyncDB = { schema = 2, characters = {} }'))
    expect(snapshots).toEqual([])
    expect(warnings[0]).toMatch(/schema is 2/)
  })

  it('accepts no characters yet', () => {
    expect(extractSnapshots(globalsOf('WowForeverSyncDB = { schema = 1 }'))).toEqual({ snapshots: [], warnings: [] })
  })

  it('skips characters without a usable capturedAt, and keeps the rest', () => {
    const source = `WowForeverSyncDB = { schema = 1, characters = { R = {
      Good = { capturedAt = 1796281805 },
      Millis = { capturedAt = 1796281805000 },
      Missing = { level = 5 },
      Weird = "not a table",
    } } }`
    const { snapshots, warnings } = extractSnapshots(globalsOf(source))
    expect(snapshots.map((s) => s.name)).toEqual(['Good'])
    expect(warnings).toHaveLength(3)
  })

  it('drops fields outside the contract limits instead of sending them', () => {
    const source = `WowForeverSyncDB = { schema = 1, characters = { R = { A = {
      capturedAt = 1796281805, level = 999, money = -5, class = "${'X'.repeat(40)}",
      zone = "  Elwynn Forest  ", equipment = { [0] = 5, [20] = 6, [5] = 1.5, [6] = 7 },
    } } } }`
    const [snapshot] = extractSnapshots(globalsOf(source)).snapshots
    expect(snapshot!.data).toEqual({ zone: 'Elwynn Forest', equipment: { '6': 7 } })
  })

  it('handles a non-table global', () => {
    expect(extractSnapshots(globalsOf('WowForeverSyncDB = 5')).warnings[0]).toMatch(/not a table/)
  })
})

describe('buildPayloads', () => {
  it('splits large uploads', () => {
    const snapshot = { realm: 'R', name: 'A', capturedAt: 1796281805, data: {} }
    const payloads = buildPayloads(Array(MAX_SNAPSHOTS_PER_REQUEST + 1).fill(snapshot), 'test')
    expect(payloads.map((p) => p.snapshots.length)).toEqual([MAX_SNAPSHOTS_PER_REQUEST, 1])
    expect(payloads[0]!.v).toBe(1)
  })
  it('sends nothing for no snapshots', () => {
    expect(buildPayloads([], 'test')).toEqual([])
  })
})
