import { describe, expect, it } from 'vitest'

import { formatMoney, formatToken } from './format'

describe('formatMoney', () => {
  it('shows gold, silver and copper', () => {
    expect(formatMoney(123456)).toBe('12g 34s 56c')
  })
  it('drops empty leading units', () => {
    expect(formatMoney(56)).toBe('56c')
    expect(formatMoney(3456)).toBe('34s 56c')
    expect(formatMoney(0)).toBe('0c')
  })
  it('keeps silver once there is gold', () => {
    expect(formatMoney(10000)).toBe('1g 0s 0c')
  })
  it('handles missing values', () => {
    expect(formatMoney(undefined)).toBe('—')
    expect(formatMoney(-1)).toBe('—')
  })
})

describe('formatToken', () => {
  it('title-cases WoW constants', () => {
    expect(formatToken('DRUID')).toBe('Druid')
  })
  it('splits camel case', () => {
    expect(formatToken('NightElf')).toBe('Night Elf')
  })
})
