import { describe, expect, it } from 'vitest'

import {
  composition,
  formatInZone,
  formatTimeInZone,
  groupLoad,
  oneOf,
  RAID_ROLES,
  splitByTime,
  utcToZonedInput,
  zonedToUtc,
  type SlotFacts,
} from './raids'

describe('zonedToUtc', () => {
  it('reads Copenhagen time in winter and in summer', () => {
    expect(zonedToUtc('2026-12-08T20:00', 'Europe/Copenhagen')?.toISOString()).toBe('2026-12-08T19:00:00.000Z')
    expect(zonedToUtc('2026-07-08T20:00', 'Europe/Copenhagen')?.toISOString()).toBe('2026-07-08T18:00:00.000Z')
  })

  it('reads US time, which can be the next day in UTC', () => {
    expect(zonedToUtc('2026-12-08T20:00', 'America/New_York')?.toISOString()).toBe('2026-12-09T01:00:00.000Z')
    expect(zonedToUtc('2026-12-08T20:00', 'America/Los_Angeles')?.toISOString()).toBe('2026-12-09T04:00:00.000Z')
  })

  it('handles the weeks when Europe and the US change clocks on different dates', () => {
    // 2027-03-20: the US is already on summer time (14 Mar), Europe not yet (28 Mar).
    expect(zonedToUtc('2027-03-20T20:00', 'America/New_York')?.toISOString()).toBe('2027-03-21T00:00:00.000Z')
    expect(zonedToUtc('2027-03-20T20:00', 'Europe/Copenhagen')?.toISOString()).toBe('2027-03-20T19:00:00.000Z')
  })

  it('moves a time skipped by the clock change forward', () => {
    // Copenhagen skips 02:00–03:00 on 2027-03-28.
    expect(zonedToUtc('2027-03-28T02:30', 'Europe/Copenhagen')?.toISOString()).toBe('2027-03-28T01:30:00.000Z')
  })

  it('refuses what is not a date and time', () => {
    expect(zonedToUtc('2026-02-31T20:00', 'Europe/Copenhagen')).toBeNull()
    expect(zonedToUtc('tomorrow', 'Europe/Copenhagen')).toBeNull()
    expect(zonedToUtc('2026-12-08 20:00', 'Europe/Copenhagen')).toBeNull()
  })

  it('round-trips through the form value', () => {
    const iso = '2026-12-09T01:00:00.000Z'
    expect(utcToZonedInput(iso, 'America/New_York')).toBe('2026-12-08T20:00')
    expect(utcToZonedInput(iso, 'Europe/Copenhagen')).toBe('2026-12-09T02:00')
    expect(zonedToUtc(utcToZonedInput(iso, 'Europe/Copenhagen'), 'Europe/Copenhagen')?.toISOString()).toBe(iso)
  })
})

describe('formatInZone', () => {
  it('shows the same start in each zone', () => {
    const iso = '2026-12-08T19:00:00.000Z'
    expect(formatInZone(iso, 'Europe/Copenhagen')).toBe('Tue 8 Dec, 20:00')
    expect(formatTimeInZone(iso, 'America/New_York')).toBe('Tue 14:00')
    expect(formatTimeInZone(iso, 'America/Los_Angeles')).toBe('Tue 11:00')
  })
})

const slot = (over: Partial<SlotFacts>): SlotFacts => ({
  status: 'confirmed',
  role: null,
  experience: null,
  region: null,
  groupNo: null,
  ...over,
})

describe('composition', () => {
  const slots = [
    slot({ role: 'tank', experience: 'veteran', region: 'US' }),
    slot({ role: 'healer', experience: 'learning', region: 'EU' }),
    slot({ role: 'ranged', region: 'EU' }),
    slot({ status: 'tentative', role: 'melee' }),
    slot({ status: 'bench', role: 'tank' }),
  ]

  it('counts confirmed raiders by role, region and experience', () => {
    const c = composition(slots, 20)
    expect(c.statuses).toEqual({ confirmed: 3, tentative: 1, bench: 1, absent: 0, unset: 0 })
    expect(c.roles).toEqual({ tank: 1, healer: 1, melee: 0, ranged: 1, unset: 0 })
    expect(c.regions).toEqual({ EU: 2, US: 1, unset: 0 })
    expect(c.experience).toEqual({ veteran: 1, experienced: 0, learning: 1, alt: 0, unset: 1 })
    expect(c.open).toBe(17)
    expect(c.over).toBe(0)
  })

  it('says when more are confirmed than fit', () => {
    const many = Array.from({ length: 12 }, () => slot({}))
    expect(composition(many, 10)).toMatchObject({ open: 0, over: 2 })
  })
})

describe('groupLoad', () => {
  it('counts per group, ignoring the unassigned and out-of-range', () => {
    const load = groupLoad([{ groupNo: 1 }, { groupNo: 1 }, { groupNo: 4 }, { groupNo: null }, { groupNo: 9 }], 20)
    expect(load).toEqual([2, 0, 0, 1])
  })
})

describe('oneOf', () => {
  it('narrows database text to a known value', () => {
    expect(oneOf(RAID_ROLES, 'tank')).toBe('tank')
    expect(oneOf(RAID_ROLES, 'bard')).toBeNull()
    expect(oneOf(RAID_ROLES, null)).toBeNull()
  })
})

describe('splitByTime', () => {
  it('keeps a raid under "coming up" until six hours after it starts', () => {
    const now = Date.parse('2026-12-08T22:00:00Z')
    const raids = [
      { starts_at: '2026-12-10T19:00:00Z' },
      { starts_at: '2026-12-08T19:00:00Z' }, // started three hours ago
      { starts_at: '2026-12-08T15:00:00Z' }, // seven hours ago
      { starts_at: '2026-12-01T19:00:00Z' },
    ]
    const { upcoming, past } = splitByTime(raids, now)
    expect(upcoming.map((r) => r.starts_at)).toEqual(['2026-12-08T19:00:00Z', '2026-12-10T19:00:00Z'])
    expect(past.map((r) => r.starts_at)).toEqual(['2026-12-08T15:00:00Z', '2026-12-01T19:00:00Z'])
  })
})
