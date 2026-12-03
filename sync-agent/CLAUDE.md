# CLAUDE.md — Wow Forever Sync / sync-agent

Read the root `../CLAUDE.md` first.

## Scope

A Node CLI that runs on the player's PC. It finds `WTF/Account/*/SavedVariables/Pepper.lua`
under `WFS_WOW_DIR`, parses it without executing it, and POSTs what Pepper saved (characters,
their sections, guild rosters, item names) to `/api/ingest` with an ingest token. Next to it,
`GuildMuster.lua` (the guild's addon, if installed) gives the profiles members share. Then it
watches those folders and does it again after every logout or /reload.

## Commands

All from `sync-agent/`:

```bash
npm test && npm run typecheck && npm run build   # the gate: run before finishing a change
npm start              # watch (reads .env; see .env.example)
npm run sync:once      # upload what is there now, exit non-zero on failure
```

## Layout

```
src/
  lua.ts        SavedVariables parser: literals only, never throws, depth/size limits
  payload.ts    PepperDB → ingest payloads (the agent's half of the contract): extract() drops
                bad entries with a warning; buildPayloads() splits by size and count
  muster.ts     GuildMuster.lua → `musters` payloads, one per guild: shared profiles only
  agent.ts      Syncer: read → hash → parse → upload, remembers what it sent
  upload.ts     POST with retry (network, 429, 5xx); no retry on other 4xx
  discover.ts   finds the account SavedVariables folders
  config.ts     env: WFS_WOW_DIR, WFS_INGEST_URL, WFS_INGEST_TOKEN, WFS_DEBOUNCE_MS
  index.ts      CLI: --once or watch (fs.watch + debounce + 60 s poll)
test/           vitest; fixtures/addon-output.lua is written by addon/tests/run.py;
                fixtures/guildmuster.lua is made up by hand (no real players)
```

## Rules

- Malformed, empty, truncated and hostile Lua must come back as `{ ok: false }`, never a throw:
  the game rewrites the file while we may be reading it. Every new parser path gets a test.
- The parser matched real Lua 5.1 on all 101 SavedVariables files of a Forever install
  (2026-12-03). After a parser change, repeat that check: parse the files with
  `dist/lua.js` and with lupa's Lua 5.1, then compare the JSON.
- Uploads must stay idempotent: the server keeps a section only if its `capturedAt` is newer
  than the stored one; the agent only skips unchanged files to save requests.
- A bad entry is dropped with a warning, never sent: the server refuses a whole request over
  one bad value. `payload.ts` repeats the server's limits for that reason; the web's
  `contract.test.ts` fails when they drift.
- The token travels with every upload: `config.ts` refuses plain http except to localhost.
- Never log the token, and never commit `.env` or real SavedVariables (`.gitignore` covers both).
- `GuildMuster.lua` is someone else's addon's file: read it, never write it. Take only
  `_saved` and `guild[*].profiles`; the account link (`acct`) is used to pick mains and never
  sent. A real copy holds other players' data: never commit one, not even trimmed.
- A profile's identity is its key in `profiles` (Guild-Muster's `key`, the roster name in lower
  case), sent as `key`. Its `name` is for showing only: on Forever it can be the first word
  alone. Send what Guild-Muster saved (role and flex as picked, even when they repeat); the
  website decides what to show.
