import { readFileSync } from 'node:fs'

import { describe, expect, it, vi } from 'vitest'

import { Syncer, type SyncDeps } from '../src/agent.js'
import type { IngestPayload } from '../src/payload.js'
import type { UploadResult } from '../src/upload.js'

const fixture = readFileSync(new URL('./fixtures/addon-output.lua', import.meta.url))

function setup(files: Record<string, Uint8Array | null>, uploads: UploadResult[] = []) {
  const sent: IngestPayload[] = []
  const logs: string[] = []
  const deps: SyncDeps = {
    readFile: async (file) => files[file] ?? null,
    upload: vi.fn(async (payload: IngestPayload): Promise<UploadResult> => {
      sent.push(payload)
      return uploads.shift() ?? { ok: true, summary: { sectionsStored: 1, sectionsUnchanged: 0, rostersStored: payload.guilds.length, rostersUnchanged: 0 } }
    }),
    log: (message) => logs.push(message),
    agent: 'test',
  }
  return { syncer: new Syncer(deps), sent, logs, files }
}

describe('Syncer', () => {
  it('uploads a file and then skips it while it is unchanged', async () => {
    const { syncer, sent } = setup({ f: fixture })
    expect(await syncer.syncFile('f')).toMatchObject({ kind: 'uploaded', characters: 2, rosters: 1 })
    expect(await syncer.syncFile('f')).toEqual({ kind: 'unchanged' })
    expect(sent).toHaveLength(1)
    expect(sent[0]!.v).toBe(1)
  })

  it('uploads again when the file changes', async () => {
    const { syncer, sent, files } = setup({ f: fixture })
    await syncer.syncFile('f')
    files.f = Buffer.from(fixture.toString('utf8').replace('1796281805', '1796299999'))
    expect((await syncer.syncFile('f')).kind).toBe('uploaded')
    expect(sent).toHaveLength(2)
  })

  it('reports a missing file without uploading', async () => {
    const { syncer, sent } = setup({})
    expect(await syncer.syncFile('f')).toEqual({ kind: 'missing' })
    expect(sent).toHaveLength(0)
  })

  it('skips an empty file, and reads it again once written', async () => {
    const { syncer, sent, files } = setup({ f: new Uint8Array() })
    expect((await syncer.syncFile('f')).kind).toBe('unreadable')
    files.f = fixture
    expect((await syncer.syncFile('f')).kind).toBe('uploaded')
    expect(sent).toHaveLength(1)
  })

  it('skips a half-written file, and reads it again once complete', async () => {
    const { syncer, sent, files } = setup({ f: fixture.subarray(0, 200) })
    expect((await syncer.syncFile('f')).kind).toBe('unreadable')
    files.f = fixture
    expect((await syncer.syncFile('f')).kind).toBe('uploaded')
    expect(sent).toHaveLength(1)
  })

  it('retries a failed upload on the next pass instead of forgetting it', async () => {
    const { syncer, sent } = setup({ f: fixture }, [{ ok: false, error: 'HTTP 500', retryable: true }])
    expect((await syncer.syncFile('f')).kind).toBe('failed')
    expect((await syncer.syncFile('f')).kind).toBe('uploaded')
    expect(sent).toHaveLength(2)
  })

  it('does not upload a file with nothing saved yet', async () => {
    const { syncer, sent, logs } = setup({ f: Buffer.from('PepperDB = { schema = 1, characters = {}, guilds = {} }') })
    expect(await syncer.syncFile('f')).toEqual({ kind: 'empty', file: 'pepper' })
    expect(sent).toHaveLength(0)
    expect(logs.join('\n')).toMatch(/nothing saved yet/)
  })

  it('survives a read error', async () => {
    const { syncer } = setup({})
    const failing = new Syncer({
      readFile: async () => {
        throw new Error('EBUSY')
      },
      upload: async () => ({ ok: true, summary: { sectionsStored: 0, sectionsUnchanged: 0, rostersStored: 0, rostersUnchanged: 0 } }),
      log: () => {},
      agent: 'test',
    })
    expect((await failing.syncFile('f')).kind).toBe('unreadable')
    expect(syncer).toBeDefined()
  })
})
