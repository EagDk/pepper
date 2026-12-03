# Project status: Wow Forever Sync

Last Updated: 2026-12-03 (Europe/Copenhagen)

> The long-form account of this project. The dashboard's view of it lives in the Apex Console
> (`projects` row `wow-forever-sync`), changed there or with `PATCH /api/roadmap/projects/wow-forever-sync`.

## Executive summary

Bridges WoW: Forever `SavedVariables` to a website. **Pepper** (the addon) saves characters,
gear and enchants, bags, bank, mail and the guild roster (read-only); a local sync agent uploads
it; a Next.js app on AWS stores it in Supabase behind RLS and shows characters, a stockpile with
restock targets per spec (Moonkin / Tank), an enchant check, the roster, and a raid planner.
Every page needs sign-in.

**Current phase:** 🟡 INITIALIZING
**Current focus:** Pepper works in the real client and its file goes through agent, server
schema and database cleanly (offline). The env points at the Apex Console's Supabase project;
next is applying the two migrations there by hand, then the first live sign-in and sync.

---

## Recent changes (2026-12-03, fourth session)

- **Pepper ran in the real client** (`/pepper probe` with bank and mailbox open). Forever build
  1.60.1 (71139), interface 16001, region US, realm names empty, realm id 0 (the GUID carries
  6931). Every API Pepper relies on exists; bank tabs are `CharacterBankTab_1..9` (48 slots in
  tab 1); enchants come through as ids and as tooltip text. Officer notes are not visible at the
  owner's rank, so none are saved.
- **The real file, end to end, offline:** the agent reads it with no warnings (3 characters: the
  level-60 Druid main with 18 equipped, 4 enchanted, 56 in bags, 83 in the bank; a bank alt with
  59 in the bank; a level-14 alt; the 660-member roster with 626 last-online times; 322 item
  names) into one 152 KB upload, which the server's zod schema accepts. Stored twice in PGlite
  with the real migrations, the second pass changes nothing.
- **Supabase: the Apex Console's project**, by the owner's decision. `web/.env.local` and
  `sync-agent/.env` are filled (gitignored); the keys work and the `wfs_` tables are not there
  yet. Sign-in now never creates a user (that project lets any account read the console's
  data), checked against the project: an unknown address gets `otp_disabled` and nothing is
  sent. Root `CLAUDE.md` has a *Cloud Supabase* section on how migrations go in there.
- **Sign-in is now email + password**, the same account as the Apex Console: no email, no
  redirect URLs, and it can never create a user. `/auth/callback` and the `next` cookie are
  gone; `/login` is the only public page. The local stack has sign-ups off too.
- Web gate: typecheck, lint, tests, build pass (run from `D:\`, see `web/CLAUDE.md`).

## Earlier (2026-12-03, third session)

- **Sign-in required everywhere.** The proxy sends signed-out visitors to `/login` and remembers
  the page (through a cookie, since Supabase only redirects to exact URLs); every page checks
  again with `requireUser()`. Checked on a production build: every page answers 307 to
  `/login?next=…`, `/login` and the callback stay open, `/api/ingest` still answers 401 itself.
- **Raid planner** (owner-only): one guild on a US server, EU and US raiders.
  - Raiders: added from the guild roster (level 60 and up by default) or by hand, tagged
    EU / US, veteran / experienced / learning / alt, with a usual role (tank, healer, melee,
    ranged) and a note. Shown with level and last online from the roster.
  - Raids: Molten Core … Naxxramas, 10/20/40, a start time entered in Copenhagen, US East or
    US West, stored in UTC and shown in all three.
  - Per raid: confirmed / tentative / bench / absent, role, group (five each, enforced when
    assigning), and counts by role, region and experience.
  - New migration `20261203120000_wfs_raid_planner.sql`: owner-only RLS, column grants, and
    composite foreign keys so nobody can put another user's raider in their raid. `rls.sql`
    covers it; three planner mutants and three earlier ones all fail the suite.
  - Web: 54 tests; typecheck, lint, build pass.

## Earlier (2026-12-03, second session)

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

- The pages have not run against a live database: the migrations are not applied anywhere yet.
  The SQL is tested in PGlite; PostgREST behaviour (upsert, views, paging) is not.
  `types/database.types.ts` is still hand-written.
- The Wowhead base URL (`web/lib/wowhead.ts`, Classic) is unverified for Forever's items, and
  some of them have ids above 200000 (e.g. 226804, 249428) that may be Forever's own.

---

## Architecture snapshot

See `CLAUDE.md` (rules, contract table, guardrails) and each subproject's `CLAUDE.md`.

---

## Backlog (in priority order)

- [ ] Apply the two `wfs_` migrations to the console project (SQL editor), check over REST
- [ ] Sign in locally, make a sync token, `npm run sync:once` with the real file
- [ ] Raid planner, later: a read-only view for raiders (no officer notes), and the server's own
      clock from Pepper so raid times can show "server time"
- [ ] Create the Amplify app on `amplify.yml` (appRoot `web`), set the four env vars
- [ ] Run the agent at Windows login (Task Scheduler or a tray app)

---

## Done

- [x] Project scaffolded (2026-12-03)
- [x] Pepper and contract v1: inventory, enchants, roster, stockpile and restock (2026-12-03)
- [x] Sign-in required on every page; raid planner (2026-12-03)
- [x] Probe in the real client; the real file verified offline end to end (2026-12-03)
