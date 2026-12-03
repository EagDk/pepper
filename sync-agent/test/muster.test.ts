import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { Syncer } from '../src/agent.js'
import { parseSavedVariables } from '../src/lua.js'
import { buildMusterPayloads, extractMuster } from '../src/muster.js'
import type { IngestPayload } from '../src/payload.js'
import type { UploadResult } from '../src/upload.js'

const fixture = readFileSync(new URL('./fixtures/guildmuster.lua', import.meta.url))

function globals(source: Uint8Array | string) {
  const parsed = parseSavedVariables(source)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.globals
}

describe('extractMuster', () => {
  const { musters, warnings } = extractMuster(globals(fixture))
  const dgg = musters.find((m) => m.guild === 'DGG')!
  const member = (key: string) => dgg.members.find((m) => m.key === key)

  it('reads each guild that has profiles, stamped with Guild-Muster\'s save time', () => {
    expect(musters.map((m) => m.guild)).toEqual(['DGG'])
    expect(dgg.capturedAt).toBe(1796281805)
    expect(dgg.members.map((m) => m.key)).toEqual([
      'bibo hairyfoot',
      'bibo stonehand',
      'mira dawnfield',
      'mira oldmain',
      'mira twoboxer',
      'no name',
      'toby flint',
    ])
    expect(warnings).toEqual([])
  })

  it('keys members by Guild-Muster\'s key, not their name, which can be the first word only', () => {
    expect(member('bibo hairyfoot')).toMatchObject({ name: 'Bibo', role: 'ranged', flex: 'tank', ready: true, attuned: ['onyxia'] })
    expect(member('bibo stonehand')).toMatchObject({ name: 'Bibo', class: 'WARRIOR', level: 42 })
    // No name at all: Guild-Muster shows the key, and so does the payload.
    expect(member('no name')).toMatchObject({ name: 'no name', class: 'MAGE' })
  })

  it('takes a full profile as shared', () => {
    expect(member('mira dawnfield')).toEqual({
      key: 'mira dawnfield',
      name: 'Mira Dawnfield',
      class: 'PRIEST',
      level: 60,
      role: 'healer',
      flex: 'ranged',
      ready: true,
      main: true,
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
      gearAt: 1796281000,
    })
  })

  it('pairs alts with the main Guild-Muster would pick, without sending the account link', () => {
    // Two profiles on one account say "main": the one marked latest wins, as in Guild-Muster.
    expect(member('mira oldmain')).toMatchObject({ main: false, mainName: 'Mira Dawnfield' })
    expect(member('mira twoboxer')).toMatchObject({ main: false, mainName: 'Mira Dawnfield' })
    // Without an account link, the profile's own flag decides.
    expect(member('toby flint')).toMatchObject({ main: true })
    expect(JSON.stringify(musters)).not.toMatch(/acct|a1|ACC-/)
  })

  it('reads nothing officer-only or personal', () => {
    const sent = JSON.stringify(musters)
    expect(sent).not.toMatch(/officers only|someone rude|officerOnly|hubExport|"race"|Human|"rev"/)
  })

  it('keeps only valid attunements, professions and gear', () => {
    const toby = member('toby flint')!
    expect(toby.attuned).toEqual(['onyxia', 'hyjal'])
    expect(toby.verified).toEqual([])
    expect(toby.flex).toBe('melee') // as saved, though it repeats the main role
    expect(toby.professions).toEqual([
      { name: 'Leatherworking', skill: 300, max: 300 },
      { name: 'Skinning', skill: 300, max: 300 },
    ])
    expect(toby.gear).toEqual([
      { slot: 7, id: 12345 },
      { slot: 8, id: 2222, ench: -15 },
    ])
    expect(member('mira oldmain')!.gearAt).toBeUndefined()
  })

  it('counts a confirmed attunement as ticked', () => {
    const g = globals(`RevenantDB = { _saved = 1796281805, guild = { G = { profiles = {
      ["a b"] = { name = "A B", att = "", attv = "barrow" } } } } }`)
    expect(extractMuster(g).musters[0]!.members[0]).toMatchObject({ attuned: ['barrow'], verified: ['barrow'] })
  })

  it('sends a guild whose profiles are empty, so the stored ones are cleared', () => {
    const { musters: m } = extractMuster(globals('RevenantDB = { _saved = 1796281805, guild = { G = { profiles = {} } } }'))
    expect(m).toEqual([{ guild: 'G', capturedAt: 1796281805, members: [] }])
  })

  it.each([
    ['no RevenantDB', 'LFGFilterDB = {}', /RevenantDB is not in this file/],
    ['RevenantDB not a table', 'RevenantDB = "x"', /not a table/],
    ['no save stamp', 'RevenantDB = { guild = { G = { profiles = {} } } }', /_saved is missing/],
    ['a save stamp in milliseconds', 'RevenantDB = { _saved = 1796281805000, guild = {} }', /_saved is missing/],
  ])('sends nothing for %s', (_label, source, warning) => {
    const result = extractMuster(globals(source))
    expect(result.musters).toEqual([])
    expect(result.warnings.join('\n')).toMatch(warning)
  })

  it('ignores guild and profile entries of the wrong shape', () => {
    const g = globals(`RevenantDB = { _saved = 1796281805, guild = {
      Broken = "x", ListOnly = { profiles = { 1, 2 } }, Fine = { profiles = { ["x y"] = "not a table",
      ["${'k'.repeat(65)}"] = { name = "Long" }, [" padded "] = { name = "Padded" },
      ["c d"] = { name = "${'N'.repeat(65)}" } } } } }`)
    const result = extractMuster(g)
    // A name too long for the contract falls back to the key; an unusable key is skipped.
    expect(result.musters).toEqual([
      {
        guild: 'Fine',
        capturedAt: 1796281805,
        members: [
          { key: 'c d', name: 'c d', ready: false, main: false, attuned: [], verified: [], professions: [], gear: [] },
        ],
      },
    ])
    expect(result.warnings).toEqual(['Guild-Muster Fine: skipped 2 profile(s) with an unusable key'])
  })

  it('builds one request per guild', () => {
    const payloads = buildMusterPayloads(musters, 'test')
    expect(payloads).toEqual([{ v: 1, agent: 'test', characters: [], guilds: [], items: [], musters: [dgg] }])
  })
})

describe('Syncer on GuildMuster.lua', () => {
  const ok = (musters?: { stored: number; unchanged: number }): UploadResult => ({
    ok: true,
    summary: { sectionsStored: 0, sectionsUnchanged: 0, rostersStored: 0, rostersUnchanged: 0, ...(musters ? { musters } : {}) },
  })

  function setup(file: Uint8Array | null, results: UploadResult[]) {
    const sent: IngestPayload[] = []
    const logs: string[] = []
    const syncer = new Syncer({
      readFile: async () => file,
      upload: async (payload) => {
        sent.push(payload)
        return results.shift() ?? ok({ stored: 0, unchanged: 1 })
      },
      log: (message) => logs.push(message),
      agent: 'test',
    })
    return { syncer, sent, logs }
  }

  it('uploads the profiles once, then skips the unchanged file', async () => {
    const { syncer, sent, logs } = setup(fixture, [ok({ stored: 1, unchanged: 0 })])
    expect(await syncer.syncFile('gm', 'muster')).toMatchObject({ kind: 'uploaded', musters: 1, members: 7 })
    expect(await syncer.syncFile('gm', 'muster')).toEqual({ kind: 'unchanged' })
    expect(sent).toHaveLength(1)
    expect(sent[0]!.musters?.[0]?.guild).toBe('DGG')
    expect(logs.join('\n')).toMatch(/Guild-Muster: 1 guild\(s\), 7 profile\(s\); 1 newer and stored, 0 unchanged/)
  })

  it('says so when the website does not store Guild-Muster data, and waits for a change', async () => {
    const { syncer, sent, logs } = setup(fixture, [ok()])
    expect(await syncer.syncFile('gm', 'muster')).toMatchObject({ kind: 'failed' })
    expect(logs.join('\n')).toMatch(/does not store Guild-Muster data/)
    expect(await syncer.syncFile('gm', 'muster')).toEqual({ kind: 'unchanged' })
    expect(sent).toHaveLength(1)
  })

  it('uploads nothing for a file without profiles', async () => {
    const { syncer, sent, logs } = setup(Buffer.from('RevenantDB = { _saved = 1796281805, guild = {} }'), [])
    expect(await syncer.syncFile('gm', 'muster')).toEqual({ kind: 'empty', file: 'muster' })
    expect(sent).toHaveLength(0)
    expect(logs.join('\n')).toMatch(/no guild profiles yet/)
  })

  it('skips a half-written file', async () => {
    // Cut in the middle of the profiles, past the header comment.
    const { syncer, sent } = setup(fixture.subarray(0, fixture.indexOf('["toby flint"]')), [])
    expect((await syncer.syncFile('gm', 'muster')).kind).toBe('unreadable')
    expect(sent).toHaveLength(0)
  })
})
