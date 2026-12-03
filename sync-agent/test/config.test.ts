import { describe, expect, it } from 'vitest'

import { loadConfig } from '../src/config.js'

const token = 'wfs_' + 'A'.repeat(43)
const base = { WFS_WOW_DIR: 'E:\\World of Warcraft\\_forever_', WFS_INGEST_TOKEN: token }

describe('loadConfig', () => {
  it('accepts a complete config and defaults to localhost', () => {
    const result = loadConfig(base)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.config.ingestUrl.href).toBe('http://localhost:3000/api/ingest')
  })

  it('lists every problem at once', () => {
    const result = loadConfig({})
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors).toHaveLength(2)
  })

  it('refuses plain http to anything but localhost', () => {
    expect(loadConfig({ ...base, WFS_INGEST_URL: 'http://example.com/api/ingest' }).ok).toBe(false)
    expect(loadConfig({ ...base, WFS_INGEST_URL: 'https://example.com/api/ingest' }).ok).toBe(true)
    expect(loadConfig({ ...base, WFS_INGEST_URL: 'http://127.0.0.1:3000/api/ingest' }).ok).toBe(true)
  })

  it('refuses a malformed token', () => {
    expect(loadConfig({ ...base, WFS_INGEST_TOKEN: 'hunter2' }).ok).toBe(false)
  })

  it('refuses a silly debounce', () => {
    expect(loadConfig({ ...base, WFS_DEBOUNCE_MS: '-1' }).ok).toBe(false)
  })
})
