# Project status: Wow Forever Sync

Last Updated: 2026-12-03 (Europe/Copenhagen)

> The long-form account of this project. The dashboard's view of it lives in the Apex Console
> (`projects` row `wow-forever-sync`), changed there or with `PATCH /api/roadmap/projects/wow-forever-sync`.

## Executive summary

Bridges WoW: Forever `SavedVariables` to a website: a Lua addon saves per-character snapshots, a
local sync agent uploads them, and a Next.js app on AWS stores them in Supabase behind RLS.

**Current phase:** 🟡 INITIALIZING
**Current focus:** the first end-to-end slice (character snapshots) is built and tested offline;
next is running it against a local database, then a cloud Supabase project and Amplify.

---

## Recent changes (2026-12-03 session)

- Scaffolded as an Apex Satellite in its own git repo at `projects/wow-forever-sync`.
- **addon/**: `WowForeverSync` saves `WowForeverSyncDB.characters[realm][name]` on login, zoning
  and logout (schema 1). `/wfs` reports the count. 8 offline tests (lupa, Lua 5.1).
- **sync-agent/**: SavedVariables parser (literals only, byte-exact UTF-8, never throws), payload
  builder, upload with retry, `--once` and watch modes. 60 tests. Cross-checked against real Lua
  5.1 on all 101 SavedVariables files of the local Forever install: 0 differences.
- **web/**: Next.js 16.5 (Cache Components), magic-link auth, sync tokens (SHA-256 at rest,
  shown once), character list, `POST /api/ingest` (bearer token, zod contract, idempotent upsert).
  21 tests incl. an addon → agent → server contract test. Typecheck, lint, build pass.
- **supabase/**: `wfs_ingest_tokens`, `wfs_snapshots` (unique per capture), `wfs_characters`
  view (security_invoker); RLS and column grants; `tests/rls.sql`. Ports 549xx.

## Not yet verified

- The migration and `rls.sql` have not run: Docker was not running. `types/database.types.ts`
  is hand-written to match; regenerate with `npm run gen:types`.
- No live sign-in or ingest against a database yet.
- The addon has not been loaded in the real client.

---

## Architecture snapshot

See `CLAUDE.md` (rules, contract table) and each subproject's `CLAUDE.md`.

---

## Backlog (in priority order)

- [ ] `npm run db:start`, `npm run test:db`, `npm run gen:types`; sign in locally and sync a real character
- [ ] Load the addon in the game (`scripts/link-addon.ps1`) and check every field on Forever
- [ ] Create a Supabase project for it (its own), apply the migration, set auth redirect URLs
- [ ] Create the Amplify app on `amplify.yml` (appRoot `web`), set the four env vars
- [ ] Decide what to sync next (bags/bank, professions via dggcrafters' file, played time)
- [ ] Run the agent at Windows login (Task Scheduler or a tray app)

---

## Done

- [x] Project scaffolded (2026-12-03)
