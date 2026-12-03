import { describe, expect, it } from 'vitest'

import { MUSTER_ROLES } from './ingest/schema'

import {
  enchantCount,
  filtersFromParams,
  filtersToParams,
  matchesFilters,
  memberKey,
  NO_FILTERS,
  primaryProfessions,
  readGear,
  readProfessions,
  ROLES,
  type MusterProfile,
  type RosterFilters,
  type RosterMember,
} from './muster'

const profile = (over: Partial<MusterProfile> = {}): MusterProfile => ({
  level: 60,
  role: 'healer',
  flex: 'ranged',
  ready: true,
  isMain: true,
  mainName: null,
  attuned: ['onyxia', 'hyjal'],
  verified: ['onyxia'],
  professions: [],
  gear: [],
  gearAt: null,
  ...over,
})

const member = (over: Partial<RosterMember> = {}): RosterMember => ({
  position: 1,
  name: 'Mira Dawnfield',
  class: 'PRIEST',
  level: 60,
  rank: 'Member',
  rankIndex: 3,
  note: null,
  officerNote: null,
  online: false,
  lastOnlineHours: 5,
  muster: profile(),
  ...over,
})

const filters = (over: Partial<RosterFilters>): RosterFilters => ({ ...NO_FILTERS, ...over })

describe('matchesFilters', () => {
  it('lets everyone through with no filters, with or without a profile', () => {
    expect(matchesFilters(member(), NO_FILTERS)).toBe(true)
    expect(matchesFilters(member({ muster: null }), NO_FILTERS)).toBe(true)
  })

  it('keeps level 60 only, by the roster level, else the profile level', () => {
    expect(matchesFilters(member({ level: 59 }), filters({ maxLevel: true }))).toBe(false)
    expect(matchesFilters(member({ level: null }), filters({ maxLevel: true }))).toBe(true)
    expect(matchesFilters(member({ level: null, muster: null }), filters({ maxLevel: true }))).toBe(false)
    // Level alone needs no Guild-Muster profile.
    expect(matchesFilters(member({ muster: null }), filters({ maxLevel: true }))).toBe(true)
  })

  it('keeps raid ready members, and drops members without a profile', () => {
    expect(matchesFilters(member(), filters({ ready: true }))).toBe(true)
    expect(matchesFilters(member({ muster: profile({ ready: false }) }), filters({ ready: true }))).toBe(false)
    expect(matchesFilters(member({ muster: null }), filters({ ready: true }))).toBe(false)
  })

  it('needs every chosen attunement, and only confirmed ones when asked', () => {
    expect(matchesFilters(member(), filters({ attuned: ['onyxia', 'hyjal'] }))).toBe(true)
    expect(matchesFilters(member(), filters({ attuned: ['onyxia', 'barrow'] }))).toBe(false)
    expect(matchesFilters(member(), filters({ attuned: ['hyjal'], verifiedOnly: true }))).toBe(false)
    expect(matchesFilters(member(), filters({ attuned: ['onyxia'], verifiedOnly: true }))).toBe(true)
  })

  it('matches a role as main role or "can also play"', () => {
    expect(matchesFilters(member(), filters({ role: 'healer' }))).toBe(true)
    expect(matchesFilters(member(), filters({ role: 'ranged' }))).toBe(true)
    expect(matchesFilters(member(), filters({ role: 'tank' }))).toBe(false)
  })

  it('keeps mains only', () => {
    expect(matchesFilters(member({ muster: profile({ isMain: false, mainName: 'X' }) }), filters({ mainsOnly: true }))).toBe(false)
  })

  it('combines filters', () => {
    const f = filters({ maxLevel: true, ready: true, attuned: ['onyxia'] })
    expect(matchesFilters(member(), f)).toBe(true)
    expect(matchesFilters(member({ level: 58 }), f)).toBe(false)
  })
})

describe('the filters in the URL', () => {
  it('round-trips', () => {
    const f = filters({ maxLevel: true, ready: true, attuned: ['onyxia', 'hyjal'], verifiedOnly: true, role: 'tank', mainsOnly: true })
    const query = filtersToParams(f)
    expect(query).toBe('lvl=60&ready=1&att=onyxia,hyjal&verified=1&role=tank&mains=1')
    expect(filtersFromParams(new URLSearchParams(query))).toEqual(f)
    expect(filtersToParams(NO_FILTERS)).toBe('')
  })

  it('ignores what it does not know', () => {
    expect(filtersFromParams(new URLSearchParams('lvl=59&ready=yes&att=onyxia,Bad;x,onyxia&role=dps'))).toEqual(
      filters({ attuned: ['onyxia'] }),
    )
  })
})

describe('reading stored profiles', () => {
  it('drops malformed professions and gear', () => {
    expect(readProfessions([{ name: 'Mining', skill: 1, max: 75 }, { name: 'X' }, null, 'Mining'])).toEqual([
      { name: 'Mining', skill: 1, max: 75 },
    ])
    expect(readProfessions('nope')).toEqual([])
    expect(readGear([{ slot: 1, id: 2 }, { slot: 5, id: 3, ench: 4 }, { slot: 'x', id: 1 }, { slot: 2, id: 2, ench: 'y' }])).toEqual([
      { slot: 1, id: 2 },
      { slot: 5, id: 3, ench: 4 },
    ])
  })

  it('keeps primary professions only, in order', () => {
    expect(
      primaryProfessions([
        { name: 'Cooking', skill: 1, max: 75 },
        { name: 'Tailoring', skill: 2, max: 75 },
        { name: 'First Aid', skill: 3, max: 75 },
        { name: 'Enchanting', skill: 4, max: 75 },
      ]).map((p) => p.name),
    ).toEqual(['Tailoring', 'Enchanting'])
  })
})

describe('enchantCount', () => {
  it('counts enchanted pieces among the enchantable ones', () => {
    const gear = [
      { slot: 1, id: 1, ench: 5 }, // head
      { slot: 2, id: 2 }, // neck: never enchantable
      { slot: 5, id: 3 }, // chest, bare
      { slot: 17, id: 4 }, // off hand: a held-in-off-hand item, known
      { slot: 16, id: 5, ench: 9 },
    ]
    const infos = new Map([[4, { classId: 4, subclassId: 0 }]])
    expect(enchantCount(gear, (id) => infos.get(id))).toEqual({ enchanted: 2, enchantable: 3 })
  })
})

describe('names and roles', () => {
  it('keys a name the way Lua lower-cases it: ASCII only', () => {
    expect(memberKey('Origami Eag')).toBe('origami eag')
    // Lua's string.lower leaves non-ASCII letters alone; so does the key.
    expect(memberKey('ÖMER ÜNAL')).toBe('Ömer Ünal')
  })

  it('labels every raid role the schema knows', () => {
    expect([...ROLES].sort()).toEqual([...MUSTER_ROLES].sort())
  })
})
