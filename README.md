# Wow Forever Sync

Your WoW: Forever characters on a website. **Pepper**, a small addon, saves what your characters
wear, carry, bank and have in the mail, and your guild's roster. A sync agent on your PC uploads
it. The website shows it, counts your stockpile against what you want on hand for each spec,
flags gear without an enchant, and plans raids: who goes, in what role and group, with times
for both European and US raiders. Everything on the site needs you to sign in.

```
Pepper (addon) ──SavedVariables──▶ sync agent (your PC) ──POST /api/ingest──▶ Next.js on AWS ──▶ Supabase
```

Addons can't use the network, so the game's own saved-data file is the bridge.

## What Pepper saves

- **Each character:** name, class, race, level, gold, zone, guild and rank. Characters are told
  apart by the game's character id, since Forever's realm names are empty.
- **Gear** with enchants, **bags**, the **bank** (when you open it) and the **mail** (when you
  open a mailbox), each with the time it was last seen.
- **The guild roster:** ranks, levels, zones, notes, last online. Read-only: Pepper never changes
  anything in the guild and sends no messages, so it sits fine next to Guild-Muster.

## What comes from Guild-Muster

Guild-Muster is the addon the guild runs. Members who use it share a profile with the guild: raid
role and what else they can play, raid ready, attunements (and which the game confirmed),
professions, the gear they wear, and which character is their main. The sync agent reads those
profiles from `GuildMuster.lua` next to Pepper's file, without changing it, and the website's
guild page shows them next to the roster with filters: level 60 only, raid ready, attunements,
role, mains only. Nothing officer-only is read, and the account link Guild-Muster uses to pair
alts with mains stays on your PC. The site never shows where members are.

Uploading the same file twice stores nothing new, and an older file never overwrites newer data.

## Running it locally

1. **Database** (needs Docker): `cd web && npm install && npm run db:start`, then copy the keys
   from `npm run db:status` into `web/.env.local` (see `web/.env.example`).
2. **Website:** `npm run dev` in `web/`, sign in at http://localhost:3000 with email and
   password, and create a sync token. Against the local stack, add the user first in Studio
   (http://localhost:54923, Authentication → Add user): there is no sign-up.
3. **Addon:** `./scripts/link-addon.ps1`, then start the game or `/reload`. `/pepper` shows what
   it has saved.
4. **Agent:** in `sync-agent/`, `npm install && npm run build`, copy `.env.example` to `.env`, fill
   in the token, then `npm start`. Log out or `/reload`, and the character appears on the site.

## Repository

| Folder | What | Tests |
|---|---|---|
| `addon/` | Pepper, the WoW addon (Lua 5.1) | `python addon/tests/run.py` |
| `sync-agent/` | Node CLI: parse SavedVariables (Pepper's, Guild-Muster's), upload | `npm test` |
| `web/` | Next.js 16 app + `/api/ingest` | `npm test` (incl. SQL, in PGlite), `npm run build` |
| `supabase/` | Migrations, local config, SQL tests | `npm --prefix web run test:db` (local stack) |
| `scripts/` | Addon linking | |

`CLAUDE.md` holds the architecture rules and the ingest contract.
