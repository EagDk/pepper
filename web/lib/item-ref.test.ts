import { describe, expect, it } from 'vitest'

import { itemRef, parseItemRef } from './item-ref'

describe('parseItemRef', () => {
  it('reads a pick from the list, an id, or a Wowhead link', () => {
    expect(parseItemRef(itemRef('Major Mana Potion', 13444))).toBe(13444)
    expect(parseItemRef('  13444 ')).toBe(13444)
    expect(parseItemRef('#13444')).toBe(13444)
    expect(parseItemRef('https://www.wowhead.com/classic/item=13444/major-mana-potion')).toBe(13444)
  })
  it('refuses anything else', () => {
    expect(parseItemRef('Major Mana Potion')).toBeNull()
    expect(parseItemRef('0')).toBeNull()
    expect(parseItemRef('99999999999')).toBeNull()
    expect(parseItemRef('')).toBeNull()
  })
})
