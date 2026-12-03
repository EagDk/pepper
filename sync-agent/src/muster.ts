import type { LuaValue } from './lua.js'
import {
  compact,
  epoch,
  INGEST_VERSION,
  int,
  isObject,
  itemId,
  LIMITS,
  modifier,
  MUSTER_ROLES,
  text,
  type IngestPayload,
  type LuaObject,
  type MusterMember,
  type MusterPayload,
  type MusterRole,
} from './payload.js'

// Guild-Muster, the addon the guild runs, read from its account-wide SavedVariables. Read-only:
// the agent never writes the file. What it takes is the profiles members share with the whole
// guild (`RevenantDB.guild[<guild>].profiles`): role, raid ready, attunements, professions, gear
// and which character is their main. Nothing officer-only is read: not the notes, blacklist,
// audit or ledgers that live next to them. The account link (`acct`) pairs alts with their main
// here, on the PC; only the result is sent.
//
// Guild-Muster stamps every save (`RevenantDB._saved`, at logout and /reload); that is the
// capture time, so re-reading the file stores nothing new and an older file never wins.

export const MUSTER_FILE = 'GuildMuster.lua'
export const MUSTER_GLOBAL = 'RevenantDB'

export interface MusterExtracted {
  musters: MusterPayload[]
  warnings: string[]
}

const ATTUNEMENT_ID = /^[a-z0-9_]{1,24}$/
const PROFESSION = /^([^:]{1,32}):(\d{1,4}):(\d{1,4})$/
const GEAR = /^(\d{1,2}):(\d{1,10}):(-?\d{1,10})$/

const role = (value: LuaValue | undefined): MusterRole | undefined => MUSTER_ROLES.find((r) => r === value)

/** "onyxia,hyjal" → ['onyxia', 'hyjal']: known-looking ids only, each once. */
function attunementIds(value: LuaValue | undefined): string[] {
  if (typeof value !== 'string') return []
  const ids = value.split(',').map((s) => s.trim()).filter((s) => ATTUNEMENT_ID.test(s))
  return [...new Set(ids)].slice(0, LIMITS.attunements)
}

/** "Enchanting:158:225,Tailoring:152:225" → [{ name, skill, max }]. */
function professions(value: LuaValue | undefined): MusterMember['professions'] {
  if (typeof value !== 'string') return []
  const out: MusterMember['professions'] = []
  for (const part of value.split(',')) {
    const match = PROFESSION.exec(part.trim())
    const name = match ? text(match[1], 32) : undefined
    if (!match || !name || out.some((p) => p.name === name)) continue
    const skill = int(Number(match[2]), 0, 1000)
    const max = int(Number(match[3]), 0, 1000)
    if (skill === undefined || max === undefined) continue
    out.push({ name, skill, max })
  }
  return out.slice(0, LIMITS.professions)
}

/** "1:10288:0,15:274149:783" → [{ slot, id, ench? }], one item per slot, by slot. */
function gear(value: LuaValue | undefined): MusterMember['gear'] {
  if (typeof value !== 'string') return []
  const out: MusterMember['gear'] = []
  for (const part of value.split(',')) {
    const match = GEAR.exec(part.trim())
    if (!match) continue
    const slot = int(Number(match[1]), 1, 19)
    const id = itemId(Number(match[2]))
    if (slot === undefined || id === undefined || out.some((g) => g.slot === slot)) continue
    out.push(compact({ slot, id, ench: modifier(Number(match[3])) }))
  }
  return out.sort((a, b) => a.slot - b.slot)
}

/** An account link, or nothing. Used here only, never sent. */
const account = (p: LuaObject) => (typeof p.acct === 'string' && p.acct !== '' ? p.acct : undefined)

/**
 * Guild-Muster's own rule for which character is a player's main (Profiles.lua, MainsByAcct):
 * per account, of the profiles marked main, the one marked latest, then the highest level, then
 * the first name. A profile without an account link is a main if it says so.
 */
function mainsByAccount(profiles: Array<[string, LuaObject]>): Map<string, string> {
  const best = new Map<string, [string, LuaObject]>()
  const beats = (a: LuaObject, b: LuaObject) => {
    const aAt = int(a.mainAt, 0, Number.MAX_SAFE_INTEGER) ?? 0
    const bAt = int(b.mainAt, 0, Number.MAX_SAFE_INTEGER) ?? 0
    if (aAt !== bAt) return aAt > bAt
    const aLevel = int(a.level, 0, 200) ?? 0
    const bLevel = int(b.level, 0, 200) ?? 0
    if (aLevel !== bLevel) return aLevel > bLevel
    return String(a.name ?? a.key ?? '') < String(b.name ?? b.key ?? '')
  }
  for (const [key, p] of profiles) {
    const acct = account(p)
    if (p.main !== true || !acct) continue
    const current = best.get(acct)
    if (!current || beats(p, current[1])) best.set(acct, [key, p])
  }
  return new Map([...best].map(([acct, [key]]) => [acct, key]))
}

function guildMuster(guild: string, profilesValue: LuaObject, capturedAt: number, warnings: string[]): MusterPayload {
  const profiles = Object.entries(profilesValue)
    .filter((entry): entry is [string, LuaObject] => isObject(entry[1]))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const mains = mainsByAccount(profiles)
  // Guild-Muster shows a profile by its name, else its key (UI/Members.lua).
  const nameOf = new Map(profiles.map(([key, p]) => [key, text(p.name, 64) ?? text(key, 64)]))

  const members: MusterMember[] = []
  let dropped = 0
  for (const [key, p] of profiles) {
    // The key is the identity, as in Guild-Muster: the roster's two-part name in lower case.
    // `name` is no identity: on Forever it can be just the first word, so two members can
    // share one.
    const memberKey = text(key, 64)
    const name = nameOf.get(key)
    if (!memberKey || memberKey !== key || !name) {
      dropped++
      continue
    }
    const acct = account(p)
    const mainKey = acct ? mains.get(acct) : undefined
    const confirmed = attunementIds(p.attv)
    // What the game confirmed counts as ticked too, as Guild-Muster shows it.
    const attuned = [...new Set([...confirmed, ...attunementIds(p.att)])].slice(0, LIMITS.attunements)
    members.push(
      compact({
        key,
        name,
        class: text(p.class, 32),
        level: int(p.level, 1, 200),
        // Both as saved, even when "can also play" repeats the main role.
        role: role(p.role),
        flex: role(p.flex),
        ready: p.ready === true,
        main: acct ? mainKey === key : p.main === true,
        mainName: mainKey && mainKey !== key ? nameOf.get(mainKey) : undefined,
        attuned,
        verified: confirmed.filter((id) => attuned.includes(id)),
        professions: professions(p.profs),
        gear: gear(p.gear),
        gearAt: epoch(p.gearAt),
      }),
    )
  }
  if (members.length > LIMITS.musterMembers) {
    dropped += members.length - LIMITS.musterMembers
    members.length = LIMITS.musterMembers
  }
  if (dropped > 0) warnings.push(`Guild-Muster ${guild}: skipped ${dropped} profile(s) with an unusable key`)
  return { guild, capturedAt, members }
}

/** Every guild's shared profiles in a parsed GuildMuster.lua. Bad entries are skipped with a warning. */
export function extractMuster(globals: Record<string, LuaValue>): MusterExtracted {
  const warnings: string[] = []
  const db = globals[MUSTER_GLOBAL]
  if (db === undefined) return { musters: [], warnings: [`${MUSTER_GLOBAL} is not in this file`] }
  if (!isObject(db)) return { musters: [], warnings: [`${MUSTER_GLOBAL} is not a table`] }
  const capturedAt = epoch(db._saved)
  if (capturedAt === undefined) {
    return { musters: [], warnings: [`${MUSTER_GLOBAL}._saved is missing: log out or /reload once with Guild-Muster on`] }
  }

  const musters: MusterPayload[] = []
  if (isObject(db.guild)) {
    for (const [key, value] of Object.entries(db.guild)) {
      const guild = text(key, 64)
      // A guild Guild-Muster has seen but holds no profiles for has nothing to send.
      if (!guild || !isObject(value) || !isObject(value.profiles)) continue
      musters.push(guildMuster(guild, value.profiles, capturedAt, warnings))
    }
  }
  return { musters: musters.sort((a, b) => (a.guild < b.guild ? -1 : a.guild > b.guild ? 1 : 0)), warnings }
}

/** One request per guild: a guild's profiles are replaced as a whole, so they travel together. */
export function buildMusterPayloads(musters: MusterPayload[], agent: string): IngestPayload[] {
  return musters.map((muster) => ({ v: INGEST_VERSION, agent, characters: [], guilds: [], items: [], musters: [muster] }))
}
