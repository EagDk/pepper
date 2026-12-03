import { watch, type FSWatcher } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { Syncer } from './agent.js'
import { loadConfig } from './config.js'
import { findAccountFolders, SAVED_VARIABLES_FILE } from './discover.js'
import { upload } from './upload.js'

// Usage:
//   npm start            watch SavedVariables and upload whenever the game writes them
//   npm run sync:once    upload what is there now, then exit (non-zero if anything failed)

const AGENT = 'wfs-sync-agent/0.1.0'
/** A safety net for missed file events: look again this often. */
const POLL_MS = 60_000

const stamp = () =>
  new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/Copenhagen', hour12: false })
const log = (message: string) => console.log(`[${stamp()}] ${message}`)

async function readIfExists(file: string): Promise<Uint8Array | null> {
  try {
    return await readFile(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function main(): Promise<number> {
  const once = process.argv.includes('--once')

  const loaded = loadConfig(process.env)
  if (!loaded.ok) {
    for (const error of loaded.errors) console.error(`config: ${error}`)
    console.error('See sync-agent/.env.example.')
    return 2
  }
  const { config } = loaded

  const folders = await findAccountFolders(config.wowDir)
  if (folders.length === 0) {
    console.error(
      `No WTF/Account/*/SavedVariables folders under ${config.wowDir}. Is WFS_WOW_DIR the WoW: Forever folder, and has the game run once?`,
    )
    return 2
  }

  const syncer = new Syncer({
    readFile: readIfExists,
    upload: (payload) => upload(payload, { url: config.ingestUrl, token: config.token }),
    log,
    agent: AGENT,
  })

  log(`Uploading to ${config.ingestUrl.origin}. Accounts: ${folders.map((f) => f.account).join(', ')}`)

  let failed = false
  for (const folder of folders) {
    const outcome = await syncer.syncFile(folder.file)
    if (outcome.kind === 'missing') log(`${folder.account}: no ${SAVED_VARIABLES_FILE} yet. Log out or /reload once with the addon enabled.`)
    if (outcome.kind === 'failed' || outcome.kind === 'unreadable') failed = true
  }
  if (once) return failed ? 1 : 0

  // Watch mode. The game rewrites the file on logout and /reload. Wait for it to settle, then
  // sync. Only one sync per file runs at a time; a change during a sync queues one more.
  const timers = new Map<string, NodeJS.Timeout>()
  const running = new Map<string, Promise<void>>()
  const queued = new Set<string>()

  const runSync = (file: string) => {
    if (running.has(file)) {
      queued.add(file)
      return
    }
    const job = syncer
      .syncFile(file)
      .then(() => undefined)
      .catch((error: unknown) => log(`error: ${file}: ${String(error)}`))
      .finally(() => {
        running.delete(file)
        if (queued.delete(file)) runSync(file)
      })
    running.set(file, job)
  }

  const schedule = (file: string) => {
    clearTimeout(timers.get(file))
    timers.set(file, setTimeout(() => runSync(file), config.debounceMs))
  }

  const watchers: FSWatcher[] = []
  for (const folder of folders) {
    try {
      const watcher = watch(folder.dir, (_event, filename) => {
        if (filename && path.basename(filename.toString()) === SAVED_VARIABLES_FILE) schedule(folder.file)
      })
      watcher.on('error', (error) => log(`warn: watching ${folder.dir} failed: ${error.message}. Polling continues.`))
      watchers.push(watcher)
    } catch (error) {
      log(`warn: cannot watch ${folder.dir}: ${String(error)}. Polling instead.`)
    }
  }
  const poll = setInterval(() => folders.forEach((folder) => runSync(folder.file)), POLL_MS)

  log('Watching for logouts and /reloads. Ctrl+C to stop.')

  await new Promise<void>((resolve) => {
    const stop = () => resolve()
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  })

  clearInterval(poll)
  timers.forEach((timer) => clearTimeout(timer))
  watchers.forEach((watcher) => watcher.close())
  await Promise.allSettled(running.values())
  log('Stopped.')
  return 0
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error)
    process.exit(1)
  },
)
