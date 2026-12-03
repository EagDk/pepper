# CLAUDE.md — Wow Forever Sync / addon

Read the root `../CLAUDE.md` first.

## Scope

The WoW addon. `WowForeverSync/` is the addon itself, and is what `scripts/link-addon.ps1` links
into `Interface/AddOns/WowForeverSync`. `tests/` is an offline harness and stays out of the game.

It keeps a snapshot per character in `WowForeverSyncDB` (account-wide SavedVariables). The game
writes that to `WTF/Account/<account>/SavedVariables/WowForeverSync.lua` on logout and /reload.
That file is the only way data leaves the game: addons can't make network calls.

## Commands

```bash
python addon/tests/run.py                  # Lua 5.1 via lupa: python -m pip install lupa
python addon/tests/run.py --write-fixture  # regenerate sync-agent/test/fixtures/addon-output.lua
```

No build: the game loads `WowForeverSync/` directly. `/reload` picks up edits; a new file in the
TOC needs a game restart.

## The client

WoW: Forever = codename **Camelot**, a fork of the **retail** client with vanilla content.
Interface `16001`. Use retail APIs behind feature checks (`if GetServerTime then …`). Lua 5.1: no
`goto`, no `//`, `unpack` not `table.unpack`. Other Forever addons in
`E:\World of Warcraft\_forever_\Interface\AddOns\` (and `projects/dggcrafters`) show API quirks.

## Rules

- What the addon saves is the ingest contract's first link. Changing a field's meaning means
  bumping `SCHEMA` in `Core.lua` and `ADDON_SCHEMA` in `sync-agent/src/payload.ts` together;
  adding a field means teaching `payload.ts` and `web/lib/ingest/schema.ts` about it.
- After changing what is saved, run `--write-fixture`; the agent's and the web's tests read it.
- `capturedAt` must come from `GetServerTime()` and change only when a new snapshot is taken:
  it is half of what makes ingest idempotent.
- Never commit real SavedVariables files.
