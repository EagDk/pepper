# Wow Forever Sync

Your WoW: Forever characters on a website. A small addon saves a snapshot of each character when
you log out; a sync agent on your PC uploads it; the website shows the latest snapshot of every
character on your account.

```
WoW addon ──SavedVariables──▶ sync agent (your PC) ──POST /api/ingest──▶ Next.js on AWS ──▶ Supabase
```

Addons can't use the network, so the game's own saved-data file is the bridge.

## What a snapshot holds

Name, realm, class, race, faction, level, gold, zone, guild and rank, and equipped item ids, plus
the moment it was taken. Each logout adds one; uploading the same file twice stores nothing new.

## Running it locally

1. **Database** (needs Docker): `cd web && npm install && npm run db:start`, then copy the keys
   from `npm run db:status` into `web/.env.local` (see `web/.env.example`).
2. **Website:** `npm run dev` in `web/`, sign in at http://localhost:3000 (the email arrives in
   Mailpit at http://localhost:54924), and create a sync token.
3. **Addon:** `./scripts/link-addon.ps1`, then start the game or `/reload`. `/wfs` shows what it
   has saved.
4. **Agent:** in `sync-agent/`, `npm install && npm run build`, copy `.env.example` to `.env`, fill
   in the token, then `npm start`. Log out or `/reload`, and the character appears on the site.

## Repository

| Folder | What | Tests |
|---|---|---|
| `addon/` | The WoW addon (Lua 5.1) | `python addon/tests/run.py` |
| `sync-agent/` | Node CLI: parse SavedVariables, upload | `npm test` |
| `web/` | Next.js 16 app + `/api/ingest` | `npm test`, `npm run build` |
| `supabase/` | Migrations, local config, RLS checks | `npm --prefix web run test:db` |
| `scripts/` | Addon linking | |

`CLAUDE.md` holds the architecture rules and the ingest contract.
