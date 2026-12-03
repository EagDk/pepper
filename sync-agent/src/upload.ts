import type { IngestPayload } from './payload.js'

export type UploadResult =
  | { ok: true; received: number; stored: number; duplicates: number }
  | { ok: false; status?: number; error: string; retryable: boolean }

export interface UploadOptions {
  url: URL
  token: string
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  /** Attempts in all, including the first. Default 4. */
  attempts?: number
  timeoutMs?: number
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * POST one payload. Network errors, 429 and 5xx are retried with backoff (1 s, 2 s, 4 s);
 * other 4xx are not, because sending the same thing again would fail the same way.
 */
export async function upload(payload: IngestPayload, options: UploadOptions): Promise<UploadResult> {
  const doFetch = options.fetch ?? fetch
  const sleep = options.sleep ?? defaultSleep
  const attempts = options.attempts ?? 4
  const body = JSON.stringify(payload)

  let last: UploadResult = { ok: false, error: 'not attempted', retryable: true }
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (attempt > 1) await sleep(1000 * 2 ** (attempt - 2))
    last = await once(doFetch, options, body)
    if (last.ok || !last.retryable) return last
  }
  return last
}

async function once(doFetch: typeof fetch, options: UploadOptions, body: string): Promise<UploadResult> {
  let response: Response
  try {
    response = await doFetch(options.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.token}`,
        'Content-Type': 'application/json',
      },
      body,
      signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
    })
  } catch (error) {
    return { ok: false, error: `could not reach ${options.url.origin}: ${describe(error)}`, retryable: true }
  }

  let json: Record<string, unknown> = {}
  try {
    json = (await response.json()) as Record<string, unknown>
  } catch {
    // A proxy's HTML error page, say. The status still tells us what happened.
  }

  if (response.ok) {
    return {
      ok: true,
      received: Number(json.received ?? 0),
      stored: Number(json.stored ?? 0),
      duplicates: Number(json.duplicates ?? 0),
    }
  }
  const message = typeof json.error === 'string' ? json.error : response.statusText || 'request failed'
  return {
    ok: false,
    status: response.status,
    error: `HTTP ${response.status}: ${message}`,
    retryable: response.status === 429 || response.status >= 500,
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause
    return cause instanceof Error ? `${error.message} (${cause.message})` : error.message
  }
  return String(error)
}
