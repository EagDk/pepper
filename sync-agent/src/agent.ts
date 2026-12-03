import { createHash } from 'node:crypto'

import { parseSavedVariables } from './lua.js'
import { buildMusterPayloads, extractMuster } from './muster.js'
import { buildPayloads, extract, type IngestPayload } from './payload.js'
import type { IngestSummary, UploadResult } from './upload.js'

export interface SyncDeps {
  /** Resolves to the file's bytes, or null when it does not exist. */
  readFile: (file: string) => Promise<Uint8Array | null>
  upload: (payload: IngestPayload) => Promise<UploadResult>
  log: (message: string) => void
  agent: string
}

/** Pepper's own file, or Guild-Muster's (read-only, for the profiles members share). */
export type FileKind = 'pepper' | 'muster'

export type SyncOutcome =
  | { kind: 'missing' }
  | { kind: 'unchanged' }
  | { kind: 'unreadable'; error: string }
  | { kind: 'empty'; file: FileKind }
  | { kind: 'uploaded'; characters: number; rosters: number; musters: number; members: number; summary: IngestSummary }
  | { kind: 'failed'; error: string }

/**
 * Reads, parses and uploads one SavedVariables file, remembering what it sent so an unchanged
 * file is not sent again. The server is idempotent too, so a restart that forgets this costs
 * one redundant upload, never a duplicate row.
 */
export class Syncer {
  private readonly lastSent = new Map<string, string>()

  constructor(private readonly deps: SyncDeps) {}

  async syncFile(file: string, kind: FileKind = 'pepper'): Promise<SyncOutcome> {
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

    let payloads: IngestPayload[]
    let counts: { characters: number; rosters: number; musters: number; members: number }
    if (kind === 'muster') {
      const { musters, warnings } = extractMuster(parsed.globals)
      for (const warning of warnings) this.deps.log(`warn: ${file}: ${warning}`)
      payloads = buildMusterPayloads(musters, this.deps.agent)
      counts = { characters: 0, rosters: 0, musters: musters.length, members: musters.reduce((n, m) => n + m.members.length, 0) }
    } else {
      const { characters, guilds, items, warnings } = extract(parsed.globals)
      for (const warning of warnings) this.deps.log(`warn: ${file}: ${warning}`)
      payloads = characters.length + guilds.length > 0 ? buildPayloads({ characters, guilds, items }, this.deps.agent) : []
      counts = { characters: characters.length, rosters: guilds.length, musters: 0, members: 0 }
    }
    if (payloads.length === 0) {
      this.lastSent.set(file, hash)
      return this.report(file, { kind: 'empty', file: kind })
    }

    const summary: IngestSummary = { sectionsStored: 0, sectionsUnchanged: 0, rostersStored: 0, rostersUnchanged: 0 }
    for (const payload of payloads) {
      const result = await this.deps.upload(payload)
      if (!result.ok) return this.report(file, { kind: 'failed', error: result.error })
      summary.sectionsStored += result.summary.sectionsStored
      summary.sectionsUnchanged += result.summary.sectionsUnchanged
      summary.rostersStored += result.summary.rostersStored
      summary.rostersUnchanged += result.summary.rostersUnchanged
      if (payload.musters?.length) {
        if (!result.summary.musters) {
          // An older website drops what it does not know and says nothing. Not again until the
          // file changes: retrying every poll would only repeat this line.
          this.lastSent.set(file, hash)
          return this.report(file, { kind: 'failed', error: 'the website does not store Guild-Muster data yet: deploy the current web/' })
        }
        summary.musters = {
          stored: (summary.musters?.stored ?? 0) + result.summary.musters.stored,
          unchanged: (summary.musters?.unchanged ?? 0) + result.summary.musters.unchanged,
        }
      }
    }
    this.lastSent.set(file, hash)
    return this.report(file, { kind: 'uploaded', ...counts, summary })
  }

  private report(file: string, outcome: SyncOutcome): SyncOutcome {
    const { log } = this.deps
    switch (outcome.kind) {
      case 'unreadable':
        log(`skip: ${file}: ${outcome.error}. Trying again on the next change.`)
        break
      case 'empty':
        log(
          outcome.file === 'muster'
            ? `ok: ${file}: Guild-Muster holds no guild profiles yet.`
            : `ok: ${file}: nothing saved yet. Log a character out or /reload.`,
        )
        break
      case 'uploaded': {
        const { summary } = outcome
        if (outcome.musters > 0) {
          log(
            `ok: ${file}: Guild-Muster: ${outcome.musters} guild(s), ${outcome.members} profile(s); ` +
              `${summary.musters?.stored ?? 0} newer and stored, ${summary.musters?.unchanged ?? 0} unchanged.`,
          )
          break
        }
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
