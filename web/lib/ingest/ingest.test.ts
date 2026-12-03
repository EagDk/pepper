import { describe, expect, it } from 'vitest'

import { ingestPayloadSchema, toSnapshotRows } from './schema'
import { bearerToken, generateToken, hashToken, isWellFormedToken, tokenPrefix } from './token'

const snapshot = {
  realm: 'Realm',
  name: 'Alice',
  capturedAt: 1_796_281_805,
  data: { class: 'DRUID', level: 60, money: 123456, equipment: { '1': 16900, '16': 19019 } },
}

describe('ingestPayloadSchema', () => {
  it('accepts a valid payload', () => {
    expect(ingestPayloadSchema.safeParse({ v: 1, snapshots: [snapshot] }).success).toBe(true)
  })
  it('accepts an empty upload', () => {
    expect(ingestPayloadSchema.safeParse({ v: 1, snapshots: [] }).success).toBe(true)
  })
  it('rejects another contract version', () => {
    expect(ingestPayloadSchema.safeParse({ v: 2, snapshots: [] }).success).toBe(false)
  })
  it('rejects millisecond timestamps', () => {
    const bad = { ...snapshot, capturedAt: 1_796_281_805_000 }
    expect(ingestPayloadSchema.safeParse({ v: 1, snapshots: [bad] }).success).toBe(false)
  })
  it('rejects equipment slots outside 1–19', () => {
    const bad = { ...snapshot, data: { equipment: { '20': 1 } } }
    expect(ingestPayloadSchema.safeParse({ v: 1, snapshots: [bad] }).success).toBe(false)
  })
  it('drops fields the contract does not know', () => {
    const extra = { ...snapshot, data: { ...snapshot.data, password: 'hunter2' } }
    const parsed = ingestPayloadSchema.parse({ v: 1, snapshots: [extra] })
    expect(parsed.snapshots[0].data).not.toHaveProperty('password')
  })
})

describe('toSnapshotRows', () => {
  it('scopes rows to the user and converts the timestamp', () => {
    const [row] = toSnapshotRows('user-1', [snapshot])
    expect(row.user_id).toBe('user-1')
    expect(row.captured_at).toBe(new Date(1_796_281_805_000).toISOString())
  })
  it('removes duplicates inside one payload', () => {
    expect(toSnapshotRows('user-1', [snapshot, snapshot])).toHaveLength(1)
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
