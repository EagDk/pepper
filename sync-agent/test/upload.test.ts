import { describe, expect, it, vi } from 'vitest'

import type { IngestPayload } from '../src/payload.js'
import { upload } from '../src/upload.js'

const payload: IngestPayload = { v: 1, agent: 'test', characters: [], guilds: [], items: [] }
const url = new URL('http://localhost:3000/api/ingest')
const token = 'wfs_' + 'a'.repeat(43)

const respond = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, statusText: 'x' })

function run(responses: Array<Response | Error>) {
  const fetch = vi.fn(async () => {
    const next = responses.shift()
    if (!next) throw new Error('no more responses')
    if (next instanceof Error) throw next
    return next
  })
  const sleep = vi.fn(async () => {})
  return { fetch, sleep, result: upload(payload, { url, token, fetch: fetch as unknown as typeof globalThis.fetch, sleep }) }
}

describe('upload', () => {
  it('sends the token and the JSON body', async () => {
    const { fetch, result } = run([respond(200, { sections: { stored: 3, unchanged: 1 }, rosters: { stored: 1, unchanged: 0 } })])
    expect(await result).toEqual({ ok: true, summary: { sectionsStored: 3, sectionsUnchanged: 1, rostersStored: 1, rostersUnchanged: 0 } })
    const [, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit]
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${token}`)
    expect(JSON.parse(init.body as string)).toEqual(payload)
  })

  it('retries network errors and 5xx with backoff', async () => {
    const { fetch, sleep, result } = run([new TypeError('fetch failed'), respond(502, 'Bad gateway'), respond(200, {})])
    expect((await result).ok).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(sleep.mock.calls).toEqual([[1000], [2000]])
  })

  it('does not retry a rejected token or payload', async () => {
    const { fetch, result } = run([respond(401, { error: 'This ingest token is unknown or has been revoked.' })])
    expect(await result).toEqual({
      ok: false,
      status: 401,
      error: 'HTTP 401: This ingest token is unknown or has been revoked.',
      retryable: false,
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('gives up after the last attempt', async () => {
    const { fetch, result } = run([respond(500, {}), respond(500, {}), respond(500, {}), respond(500, {})])
    const outcome = await result
    expect(outcome.ok).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it('copes with a non-JSON error page', async () => {
    const { result } = run([respond(400, '<html>nope</html>')])
    expect(await result).toMatchObject({ ok: false, status: 400, retryable: false })
  })
})
