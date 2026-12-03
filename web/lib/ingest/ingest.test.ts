import { describe, expect, it } from 'vitest'

import { ingestPayloadSchema, readInfo } from './schema'
import { bearerToken, generateToken, hashToken, isWellFormedToken, tokenPrefix } from './token'

const character = {
  guid: 'Player-91-0A1B2C3D',
  name: 'Origami Dolphin',
  world: 'PvE',
  ruleset: 'normal',
  info: { capturedAt: 1_796_281_805, class: 'DRUID', level: 60, money: 123456 },
  equipped: { capturedAt: 1_796_281_805, items: [{ slot: 5, id: 16897, ench: 1891 }] },
  bags: { capturedAt: 1_796_281_805, items: [{ id: 13444, count: 20 }] },
}
const payload = (characters: unknown[] = [character], extra: Record<string, unknown> = {}) => ({
  v: 1,
  characters,
  guilds: [],
  items: [],
  ...extra,
})
const accepts = (value: unknown) => ingestPayloadSchema.safeParse(value).success

describe('ingestPayloadSchema', () => {
  it('accepts a valid payload, and an empty one', () => {
    expect(accepts(payload())).toBe(true)
    expect(accepts(payload([]))).toBe(true)
  })
  it('rejects another contract version', () => {
    expect(accepts({ ...payload(), v: 2 })).toBe(false)
  })
  it('rejects millisecond timestamps', () => {
    expect(accepts(payload([{ ...character, bags: { capturedAt: 1_796_281_805_000, items: [] } }]))).toBe(false)
  })
  it('rejects a bad guid, a zero enchant, and two items in one slot', () => {
    expect(accepts(payload([{ ...character, guid: 'Player 1' }]))).toBe(false)
    expect(accepts(payload([{ ...character, bags: { capturedAt: 1_796_281_805, items: [{ id: 1, count: 1, ench: 0 }] } }]))).toBe(false)
    const twice = { capturedAt: 1_796_281_805, items: [{ slot: 1, id: 1 }, { slot: 1, id: 2 }] }
    expect(accepts(payload([{ ...character, equipped: twice }]))).toBe(false)
  })
  it('rejects an unknown ruleset and equipped slots outside 1–19', () => {
    expect(accepts(payload([{ ...character, ruleset: 'weird' }]))).toBe(false)
    expect(accepts(payload([{ ...character, equipped: { capturedAt: 1_796_281_805, items: [{ slot: 20, id: 1 }] } }]))).toBe(false)
  })
  it('caps what one request may carry', () => {
    const many = Array.from({ length: 201 }, (_, i) => ({ ...character, guid: `Player-1-${i}` }))
    expect(accepts(payload(many))).toBe(false)
  })
  it('drops fields the contract does not know', () => {
    const parsed = ingestPayloadSchema.parse(payload([{ ...character, password: 'hunter2' }]))
    expect(parsed.characters[0]).not.toHaveProperty('password')
  })
})

describe('readInfo', () => {
  it('reads a stored info block, and survives garbage', () => {
    expect(readInfo({ class: 'DRUID', level: 60 })).toEqual({ class: 'DRUID', level: 60 })
    expect(readInfo({ level: 'sixty' })).toEqual({})
    expect(readInfo(null)).toEqual({})
  })
})

describe('ingest tokens', () => {
  it('generates well-formed, unique tokens', () => {
    const a = generateToken()
    const b = generateToken()
    expect(isWellFormedToken(a)).toBe(true)
    expect(a).not.toBe(b)
  })
  it('hashes to 64 hex characters', () => {
    expect(hashToken('wfs_x')).toMatch(/^[0-9a-f]{64}$/)
  })
  it('keeps only a short prefix', () => {
    expect(tokenPrefix('wfs_abcdefgh')).toBe('wfs_abcd')
  })
  it('reads bearer headers strictly', () => {
    expect(bearerToken('Bearer wfs_abc')).toBe('wfs_abc')
    expect(bearerToken('bearer   wfs_abc')).toBe('wfs_abc')
    expect(bearerToken('Basic abc')).toBeNull()
    expect(bearerToken(null)).toBeNull()
    expect(bearerToken('Bearer a b')).toBeNull()
  })
})
