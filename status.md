# Project status: Wow Forever Sync

Last Updated: 2026-12-03 (Europe/Copenhagen)

> The long-form account of this project. The dashboard's view of it lives in the Apex Console
> (`projects` row `wow-forever-sync`), changed there or with `PATCH /api/roadmap/projects/wow-forever-sync`.

## Executive summary

Bridges WoW: Forever `SavedVariables` to a website. **Pepper** (the addon) saves characters,
gear and enchants, bags, bank, mail and the guild roster (read-only); a local sync agent uploads
it; a Next.js app on AWS stores it in Supabase behind RLS and shows characters, a stockpile with
restock targets per spec (Moonkin / Tank), an enchant check, and the roster.

**Current phase:** 🟡 INITIALIZING
**Current focus:** contract v1 is built and tested offline, the SQL included (PGlite). Next: the
in-game probe, then a live run against a local Supabase, then the raid planner.

---

## Recent changes (2026-12-03, second session)

- **On GitHub:** github.com/EagDk/pepper (`main`).
- **Addon renamed to Pepper** (`addon/Pepper`, `PepperDB`, `/pepper`); the game's AddOns junction
  points at it. Rebuilt for Forever's quirks: realm names are empty, so characters are keyed by
  GUID and the ruleset stands in for the realm; first name + surname; secret values guarded.
- **Pepper saves** info, equipped (with enchant ids and tooltip text), bags, bank tabs (while the
  bank is open), mail (while open, with COD left out of the gold), and the guild roster. Each
  section has its own `capturedAt`. Work is debounced, deferred in combat, and errors are
  recorded instead of thrown. `/pepper probe` records which client APIs exist.
- **Guild: read-only by design.** Guild-Muster runs in the guild; Pepper never requests roster
  updates, changes settings or notes, or sends addon/chat messages. The harness traps each call.
  18 addon tests.
- **Contract v1** across addon → agent → zod → `wfs_ingest()`: per-section replace-if-newer,
  one transaction per upload, uploads split by size and count. Agent: 71 tests.
- **Database rewritten** (never applied anywhere, so in place): characters by GUID with a
  user-set role (Main / Bank alt / Other), info history, inventory sections and items, item
  names, guild rosters and members, restock targets, a `wfs_stockpile` view. RLS and column
  grants everywhere; `wfs_ingest()` runs for the service role only.
- **SQL tested without Docker:** PGlite runs the migration, the agent's real output through
  `wfs_ingest()` (idempotency, older-never-overwrites, renames, rosters, stockpile split) and
  `supabase/tests/rls.sql`. Mutation-checked: a leaked function grant, an open officer-notes
  policy, an updatable name, and a missing newer-than guard each fail the suite.
- **Web:** characters (role selector, gold incl. mail), character page (gear + enchant check,
  bags, bank, mail with "as of" times), stockpile (restock targets per spec, shortfall, on hand
  by role and location), guild roster. 37 tests; typecheck, lint, build pass.

## Not yet verified

- **Pepper has not run in the real client since the rename.** `/pepper probe` (bank and mailbox
  open) then `/reload` will show which assumed APIs Forever really has.
- The pages have not run against a live database: Docker was not running. The SQL is tested in
  PGlite; PostgREST behaviour (upsert, views, paging) is not. `types/database.types.ts` is still
  hand-written; regenerate with `npm run gen:types`.
- The Wowhead base URL (`web/lib/wowhead.ts`, Classic) is unverified for Forever's items.

---

## Architecture snapshot

See `CLAUDE.md` (rules, contract table, guardrails) and each subproject's `CLAUDE.md`.

---

## Backlog (in priority order)

- [ ] In game: `/pepper probe` with the bank and a mailbox open, `/reload`, read `PepperDB.probe`
- [ ] `npm run db:start`, `npm run test:db`, `npm run gen:types`; sign in locally and sync a real character
- [ ] Raid planner: multiple raids, EU and US raiders, experience tags (veteran / experienced /
      learning / alt), roles and groups. Waits on: one guild across time zones or one per region,
      and whether raiders see it
- [ ] Create a Supabase project for it (its own), apply the migration, set auth redirect URLs
- [ ] Create the Amplify app on `amplify.yml` (appRoot `web`), set the four env vars
- [ ] Run the agent at Windows login (Task Scheduler or a tray app)

---

## Done

- [x] Project scaffolded (2026-12-03)
- [x] Pepper and contract v1: inventory, enchants, roster, stockpile and restock (2026-12-03)
