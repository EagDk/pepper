# CLAUDE.md — Wow Forever Sync / sync-agent

Read the root `../CLAUDE.md` first.

## Scope

A Node CLI that runs on the player's PC. It finds `WTF/Account/*/SavedVariables/WowForeverSync.lua`
under `WFS_WOW_DIR`, parses it without executing it, and POSTs the snapshots to `/api/ingest` with
an ingest token. Then it watches those folders and does it again after every logout or /reload.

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
  payload.ts    WowForeverSyncDB → ingest payload (the agent's half of the contract)
  agent.ts      Syncer: read → hash → parse → upload, remembers what it sent
  upload.ts     POST with retry (network, 429, 5xx); no retry on other 4xx
  discover.ts   finds the account SavedVariables folders
  config.ts     env: WFS_WOW_DIR, WFS_INGEST_URL, WFS_INGEST_TOKEN, WFS_DEBOUNCE_MS
  index.ts      CLI: --once or watch (fs.watch + debounce + 60 s poll)
test/           vitest; fixtures/addon-output.lua is written by addon/tests/run.py
```

## Rules

- Malformed, empty, truncated and hostile Lua must come back as `{ ok: false }`, never a throw:
  the game rewrites the file while we may be reading it. Every new parser path gets a test.
- The parser matched real Lua 5.1 on all 101 SavedVariables files of a Forever install
  (2026-12-03). After a parser change, repeat that check: parse the files with
  `dist/lua.js` and with lupa's Lua 5.1, then compare the JSON.
- Uploads must stay idempotent: the server dedupes on (user, realm, name, capturedAt); the agent
  only skips unchanged files to save requests.
- The token travels with every upload: `config.ts` refuses plain http except to localhost.
- Never log the token, and never commit `.env` or real SavedVariables (`.gitignore` covers both).
