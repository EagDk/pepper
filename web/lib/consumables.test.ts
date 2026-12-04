import { describe, expect, it } from 'vitest'

import { consumableKind, onHandMatches, readOnHandFilter, type ItemClassInfo } from './consumables'

const item = (name: string, classId: number | null, subclassId: number | null): ItemClassInfo => ({ name, classId, subclassId })

describe('consumableKind', () => {
  it('follows the game\'s consumable subclasses', () => {
    expect(consumableKind(item('Major Mana Potion', 0, 1))).toBe('potion')
    expect(consumableKind(item('Elixir of Giant Growth', 0, 2))).toBe('elixir')
    expect(consumableKind(item('Flask of the Titans', 0, 3))).toBe('flask')
    expect(consumableKind(item('Scroll of Stamina IV', 0, 4))).toBe('scroll')
    expect(consumableKind(item('Heavy Kodo Stew', 0, 5))).toBe('food')
    expect(consumableKind(item('Brilliant Wizard Oil', 0, 6))).toBe('oil')
    expect(consumableKind(item('Heavy Runecloth Bandage', 0, 7))).toBe('bandage')
  })

  it('falls back to the name where the game says "Other"', () => {
    // Forever files this quest elixir under Other (seen in the owner's bags).
    expect(consumableKind(item('Bloodkelp Elixir of Dodging', 0, 8))).toBe('elixir')
    expect(consumableKind(item('Brilliant Mana Oil', 0, 8))).toBe('oil')
    expect(consumableKind(item('Blessed Sunfruit Juice', 0, 8))).toBe('other')
    expect(consumableKind(item('Aquadynamic Fish Attractor', 0, 14))).toBe('other')
  })

  it('takes oils and stones filed as trade goods, but not reagents', () => {
    expect(consumableKind(item('Dense Sharpening Stone', 7, 0))).toBe('oil')
    expect(consumableKind(item('Wizard Oil', 7, 0))).toBe('oil')
    expect(consumableKind(item('Fire Oil', 7, 11))).toBeNull()
    expect(consumableKind(item('Peacebloom', 7, 9))).toBeNull()
  })

  it('says nothing about other items or unknown ones', () => {
    expect(consumableKind(item('Thick Leather', 7, 6))).toBeNull()
    expect(consumableKind(item('Some Sword', 2, 7))).toBeNull()
    expect(consumableKind(undefined)).toBeNull()
  })
})

describe('the On hand filter', () => {
  const stew = item('Heavy Kodo Stew', 0, 5)
  const leather = item('Thick Leather', 7, 6)
  const stone = item('Dense Sharpening Stone', 7, 0)

  it('shows consumables by default, and reads only known filters from the URL', () => {
    expect(readOnHandFilter(undefined)).toBe('consumables')
    expect(readOnHandFilter('flask')).toBe('flask')
    expect(readOnHandFilter('nonsense')).toBe('consumables')
    expect(readOnHandFilter(['flask'])).toBe('consumables')
  })

  it('matches each filter', () => {
    expect([stew, leather, stone].map((i) => onHandMatches('consumables', i))).toEqual([true, false, true])
    expect([stew, leather, stone].map((i) => onHandMatches('food', i))).toEqual([true, false, false])
    expect([stew, leather, stone].map((i) => onHandMatches('oil', i))).toEqual([false, false, true])
    // A stone counts as a consumable, not as a trade good.
    expect([stew, leather, stone].map((i) => onHandMatches('trade', i))).toEqual([false, true, false])
    expect([stew, leather, stone, undefined].map((i) => onHandMatches('all', i))).toEqual([true, true, true, true])
    expect(onHandMatches('consumables', undefined)).toBe(false)
  })
})
