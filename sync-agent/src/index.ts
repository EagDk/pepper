import { watch, type FSWatcher } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { Syncer, type FileKind } from './agent.js'
import { loadConfig } from './config.js'
import { findAccountFolders, SAVED_VARIABLES_FILE } from './discover.js'
import { MUSTER_FILE } from './muster.js'
import { upload } from './upload.js'

// Usage:
//   npm start            watch SavedVariables and upload whenever the game writes them
//   npm run sync:once    upload what is there now, then exit (non-zero if anything failed)
//
// Two files per account: Pepper's, and Guild-Muster's if the guild's addon is installed (read
// only: the profiles members share with the guild).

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

  const files = folders.flatMap((folder) => [
    { file: folder.file, kind: 'pepper' as FileKind, account: folder.account },
    { file: folder.musterFile, kind: 'muster' as FileKind, account: folder.account },
  ])
  const kindOf = new Map(files.map((f) => [f.file, f.kind]))

  let failed = false
  for (const { file, kind, account } of files) {
    const outcome = await syncer.syncFile(file, kind)
    if (outcome.kind === 'missing') {
      log(
        kind === 'pepper'
          ? `${account}: no ${SAVED_VARIABLES_FILE} yet. Log out or /reload once with Pepper enabled.`
          : `${account}: no ${MUSTER_FILE}, so no Guild-Muster profiles. That is fine without the guild's addon.`,
      )
    }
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
      .syncFile(file, kindOf.get(file) ?? 'pepper')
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
        const name = filename ? path.basename(filename.toString()) : ''
        if (name === SAVED_VARIABLES_FILE) schedule(folder.file)
        if (name === MUSTER_FILE) schedule(folder.musterFile)
      })
      watcher.on('error', (error) => log(`warn: watching ${folder.dir} failed: ${error.message}. Polling continues.`))
      watchers.push(watcher)
    } catch (error) {
      log(`warn: cannot watch ${folder.dir}: ${String(error)}. Polling instead.`)
    }
  }
  const poll = setInterval(() => files.forEach(({ file }) => runSync(file)), POLL_MS)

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

// Set the exit code and let Node finish on its own. process.exit() while fetch's keep-alive
// sockets are still closing trips a libuv assertion on Windows (Node 24: "Assertion failed:
// !(handle->flags & UV_HANDLE_CLOSING)", exit code 0xC0000409) after the work is done.
main().then(
  (code) => {
    process.exitCode = code
  },
  (error: unknown) => {
    console.error(error)
    process.exitCode = 1
  },
)
