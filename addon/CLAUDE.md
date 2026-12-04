# CLAUDE.md — Wow Forever Sync / addon

Read the root `../CLAUDE.md` first.

## Scope

The WoW addon **Pepper**. `Pepper/` is the addon itself, and is what `scripts/link-addon.ps1`
links into `Interface/AddOns/Pepper`. `tests/` is an offline harness and stays out of the game.

Pepper keeps everything in `PepperDB` (account-wide SavedVariables). The game writes that to
`WTF/Account/<account>/SavedVariables/Pepper.lua` on logout and /reload. That file is the only way
data leaves the game: addons can't make network calls.

```
Pepper.toc   Interface 16001, SavedVariables: PepperDB
Core.lua     the PepperDB layout (comment at the top), identity (GUID, world, ruleset, region),
             a task runner (debounced, deferred in combat, errors recorded not thrown), /pepper
Scan.lua     info, equipped (with enchants), bags, bank (while open), mail (while open)
Guild.lua    the roster, read-only
Probe.lua    /pepper probe: which client APIs exist, saved into PepperDB.probe; also whether
             C_TradeSkillUI describes recipes nobody on the account knows (samples and a
             time-boxed spell id sweep, ~2 s), and which auction house calls exist
```

## Commands

```bash
python addon/tests/run.py                  # Lua 5.1 via lupa: python -m pip install lupa
python addon/tests/run.py --write-fixture  # regenerate sync-agent/test/fixtures/addon-output.lua
```

No build: the game loads `Pepper/` directly. `/reload` picks up edits; a new file in the TOC
needs a game restart. In game: `/pepper` (status, last error), `/pepper probe` (then `/reload`
and read `PepperDB.probe` from `Pepper.lua`).

## The client

WoW: Forever = codename **Camelot**, a fork of the **retail** client with vanilla content.
Interface `16001`. Use retail APIs behind feature checks (`if GetServerTime then …`). Lua 5.1: no
`goto`, no `//`, `unpack` not `table.unpack`. Other Forever addons in
`E:\World of Warcraft\_forever_\Interface\AddOns\` (and `projects/dggcrafters`) show API quirks.

What is known (2026-12-03, from installed Forever addons; `/pepper probe` confirms in game):

- `GetRealmName()` returns `""` and `GetRealmID()` 0. The ruleset (`C_GameRules`,
  `Enum.GameRule.*Ruleset`) stands in for the realm as `world`. Characters are keyed by
  `UnitGUID("player")`.
- `UnitName("player")` returns first name and surname as two values; Pepper joins them.
- Values can be **secret** (`issecretvalue`): never compare or index with one; `ns.Text` and
  `ns.Number` turn them into nil.
- Bank tabs are `Enum.BagIndex.CharacterBankTab_1..9`; `GetGuildRosterInfo` has retail's 17
  returns (GUID last); enchant text comes from `C_TooltipInfo.GetInventoryItem`.

## Rules

- **Read-only on the guild.** Never call `GuildRoster`/`C_GuildInfo.GuildRoster`,
  `SetGuildRosterShowOffline`, note setters, promote/demote/invite/uninvite,
  `SetGuildRosterSelection`, `SendAddonMessage` or any chat send. Listen for
  `GUILD_ROSTER_UPDATE`; Guild-Muster and the default UI cause it. The harness traps every one of
  these; a new guild feature that needs one is a question for the user, not a workaround.
- Pepper sends nothing to anyone: no addon messages, no chat, no whispers.
- What the addon saves is the ingest contract's first link. Changing a field's meaning means
  bumping `PepperDB.schema` in `Core.lua` and `ADDON_SCHEMA` in `sync-agent/src/payload.ts`
  together; adding a field means teaching `payload.ts` and `web/lib/ingest/schema.ts` about it.
- After changing what is saved, run `--write-fixture`; the agent's and the web's tests read it.
- Every section's `capturedAt` comes from `GetServerTime()` and changes only when that section
  is scanned again: the server keeps the newest, so it is what makes ingest idempotent.
- Bank and mail are scanned only while open; their last scan stays until the next visit.
- Never commit real SavedVariables files.
