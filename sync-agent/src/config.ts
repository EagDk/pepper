export interface AgentConfig {
  /** The WoW: Forever install folder, holding WTF/ and Interface/. */
  wowDir: string
  ingestUrl: URL
  token: string
  /** Wait this long after the last change before reading a file. */
  debounceMs: number
}

export type ConfigResult = { ok: true; config: AgentConfig } | { ok: false; errors: string[] }

const TOKEN_PATTERN = /^wfs_[A-Za-z0-9_-]{43}$/
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

export function loadConfig(env: NodeJS.ProcessEnv): ConfigResult {
  const errors: string[] = []

  const wowDir = env.WFS_WOW_DIR?.trim()
  if (!wowDir) errors.push('WFS_WOW_DIR is not set: point it at the WoW: Forever folder (the one holding WTF/).')

  let ingestUrl: URL | undefined
  const rawUrl = env.WFS_INGEST_URL?.trim() || 'http://localhost:3000/api/ingest'
  try {
    ingestUrl = new URL(rawUrl)
    if (ingestUrl.protocol !== 'https:' && !(ingestUrl.protocol === 'http:' && LOCAL_HOSTS.has(ingestUrl.hostname))) {
      errors.push('WFS_INGEST_URL must use https (plain http is allowed for localhost only): the token travels with every upload.')
    }
  } catch {
    errors.push(`WFS_INGEST_URL is not a URL: ${rawUrl}`)
  }

  const token = env.WFS_INGEST_TOKEN?.trim() ?? ''
  if (!token) errors.push('WFS_INGEST_TOKEN is not set: create one on the website\'s Sync tokens page.')
  else if (!TOKEN_PATTERN.test(token)) errors.push('WFS_INGEST_TOKEN does not look like a sync token (wfs_…).')

  const debounceMs = Number(env.WFS_DEBOUNCE_MS ?? 2000)
  if (!Number.isInteger(debounceMs) || debounceMs < 0 || debounceMs > 60_000) {
    errors.push('WFS_DEBOUNCE_MS must be a whole number of milliseconds between 0 and 60000.')
  }

  if (errors.length > 0 || !wowDir || !ingestUrl) return { ok: false, errors }
  return { ok: true, config: { wowDir, ingestUrl, token, debounceMs } }
}
