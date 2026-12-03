import { createHash } from 'node:crypto'

import { parseSavedVariables } from './lua.js'
import { buildPayloads, extract, type IngestPayload } from './payload.js'
import type { IngestSummary, UploadResult } from './upload.js'

export interface SyncDeps {
  /** Resolves to the file's bytes, or null when it does not exist. */
  readFile: (file: string) => Promise<Uint8Array | null>
  upload: (payload: IngestPayload) => Promise<UploadResult>
  log: (message: string) => void
  agent: string
}

export type SyncOutcome =
  | { kind: 'missing' }
  | { kind: 'unchanged' }
  | { kind: 'unreadable'; error: string }
  | { kind: 'empty' }
  | { kind: 'uploaded'; characters: number; rosters: number; summary: IngestSummary }
  | { kind: 'failed'; error: string }

/**
 * Reads, parses and uploads one SavedVariables file, remembering what it sent so an unchanged
 * file is not sent again. The server is idempotent too, so a restart that forgets this costs
 * one redundant upload, never a duplicate row.
 */
export class Syncer {
  private readonly lastSent = new Map<string, string>()

  constructor(private readonly deps: SyncDeps) {}

  async syncFile(file: string): Promise<SyncOutcome> {
    const { log } = this.deps

    let bytes: Uint8Array | null
    try {
      bytes = await this.deps.readFile(file)
    } catch (error) {
      return this.report(file, { kind: 'unreadable', error: String(error) })
    }
    if (bytes === null) return { kind: 'missing' }
    if (bytes.length === 0) return this.report(file, { kind: 'unreadable', error: 'the file is empty (the game may be writing it)' })

    const hash = createHash('sha256').update(bytes).digest('hex')
    if (this.lastSent.get(file) === hash) return { kind: 'unchanged' }

    const parsed = parseSavedVariables(bytes)
    if (!parsed.ok) return this.report(file, { kind: 'unreadable', error: parsed.error })

    const { characters, guilds, items, warnings } = extract(parsed.globals)
    for (const warning of warnings) log(`warn: ${file}: ${warning}`)
    if (characters.length === 0 && guilds.length === 0) {
      this.lastSent.set(file, hash)
      return this.report(file, { kind: 'empty' })
    }

    const summary: IngestSummary = { sectionsStored: 0, sectionsUnchanged: 0, rostersStored: 0, rostersUnchanged: 0 }
    for (const payload of buildPayloads({ characters, guilds, items }, this.deps.agent)) {
      const result = await this.deps.upload(payload)
      if (!result.ok) return this.report(file, { kind: 'failed', error: result.error })
      summary.sectionsStored += result.summary.sectionsStored
      summary.sectionsUnchanged += result.summary.sectionsUnchanged
      summary.rostersStored += result.summary.rostersStored
      summary.rostersUnchanged += result.summary.rostersUnchanged
    }
    this.lastSent.set(file, hash)
    return this.report(file, { kind: 'uploaded', characters: characters.length, rosters: guilds.length, summary })
  }

  private report(file: string, outcome: SyncOutcome): SyncOutcome {
    const { log } = this.deps
    switch (outcome.kind) {
      case 'unreadable':
        log(`skip: ${file}: ${outcome.error}. Trying again on the next change.`)
        break
      case 'empty':
        log(`ok: ${file}: nothing saved yet. Log a character out or /reload.`)
        break
      case 'uploaded': {
        const { summary } = outcome
        log(
          `ok: ${file}: ${outcome.characters} character(s), ${outcome.rosters} roster(s); ` +
            `${summary.sectionsStored + summary.rostersStored} part(s) newer and stored, ` +
            `${summary.sectionsUnchanged + summary.rostersUnchanged} unchanged.`,
        )
        break
      }
      case 'failed':
        log(`error: ${file}: upload failed: ${outcome.error}`)
        break
    }
    return outcome
  }
}
