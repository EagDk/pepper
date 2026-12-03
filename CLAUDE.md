# Wow Forever Sync

Solo monorepo bridging WoW ("WoW Forever") `SavedVariables` data to a Next.js App Router web app on AWS backed by Supabase Auth + Postgres.

**Archetype:** Satellite (Apex) · **Status:** 🟡 INITIALIZING (see `status.md`)

The addon is **Pepper**. It saves characters, gear and enchants, bags, bank, mail and the guild
roster. The website turns that into a stockpile with restock targets per spec (Moonkin / Tank),
an enchant check, the guild roster, and a raid planner for one guild on a US server with EU and
US raiders. Every page needs sign-in; the planner is for the owner only.

The guild runs **Guild-Muster**, another addon. The agent also reads its account-wide
`GuildMuster.lua` (read-only) for the profiles members share with the guild: role, raid ready,
attunements, professions, gear, main/alt. The roster page shows and filters them.

## Repo Layout
- `addon/` — WoW Lua addon source (linked into WoW `Interface/AddOns/`).
- `sync-agent/` — Local file watcher that parses `SavedVariables/*.lua` into JSON and POSTs to `/api/ingest`.
- `web/` — Next.js App Router app deployed to AWS (`@supabase/ssr` + Postgres RLS).
- `scripts/` — Helper scripts (linking addon, local dev/sync utilities).

Also at the root: `supabase/` (migrations, `config.jsonc`, SQL tests) and `amplify.yml`.
Each subproject has its own `CLAUDE.md`; read it before working there.

## Core Architecture Rules
- Addons cannot make network calls; data flows Lua `SavedVariables` -> local `sync-agent` -> `POST /api/ingest` -> Supabase Postgres.
- Never commit `.env*`, secrets, service-role keys, ingest tokens, or local `SavedVariables` dumps.
- Always design ingest payloads to be idempotent/deduplicated so re-reading a `SavedVariables` file does not duplicate records.
- In `web/`, use `@supabase/ssr` cookie handling (`getAll`/`setAll`) and validate users on the server with `supabase.auth.getUser()` (never trust `getSession()` for auth gates).
- Keep Supabase tables behind Row-Level Security (RLS) scoped to the authenticated user.
- **Guild data is read-only.** The guild runs Guild-Muster. Pepper reads the roster and never
  changes guild state, requests roster updates, or sends addon/chat messages (`addon/CLAUDE.md`
  lists the forbidden calls; the addon tests trap them).
- **Guild-Muster's file is read, never written.** The agent takes `RevenantDB._saved` and
  `RevenantDB.guild[<guild>].profiles` only: never its blacklist, kill-on-sight list, officer
  notes, audit or ledgers. The account link (`acct`) pairs alts with mains on the PC and is never
  sent. The website never shows where guild members are (`zone`).

## Verification & Workflow
- Before finishing any change in `web/`, run typecheck, lint, and build commands from `web/` and fix any errors.
- Before finishing any change in `sync-agent/`, run its test/typecheck/build command and verify malformed/empty Lua inputs are handled safely.
- For changes touching more than ~3 files or schema/API contracts, propose a short plan before editing code.
- Never run destructive database or git commands without explicit confirmation.

### Never without the user's explicit go-ahead

- git: `reset --hard`, `push --force`, `clean -fd`, `branch -D`, `checkout -- .`, `rebase`, any
  history rewrite, adding or changing a remote. (`origin` is github.com/EagDk/pepper; pushing
  finished, verified work to it is fine.)
- Supabase: `db reset`, `db push`, `link`, or `migration repair` against anything but the local
  stack; `drop` or `truncate` in a migration; editing a migration that has been applied anywhere
  but locally (add a new one instead).
- The game folder: deleting or rewriting anything under `WTF/` (SavedVariables are the player's
  data, and the game rewrites them on logout).

## Commands

```bash
# web/
npm run dev | build | lint | typecheck | test   # test includes the SQL tests (PGlite, no Docker)
npm run db:start | db:stop | db:status | db:reset   # local Supabase (needs Docker)
npm run gen:types                                   # types/database.types.ts from the local DB
npm run test:db                                     # supabase/tests/rls.sql against the local DB

# sync-agent/
npm test && npm run typecheck && npm run build
npm start              # watch and upload
npm run sync:once      # upload what's there, then exit

# addon/
python addon/tests/run.py                  # Lua 5.1 via lupa (python -m pip install lupa)
python addon/tests/run.py --write-fixture  # after changing what the addon saves

# scripts/
./scripts/link-addon.ps1   # junction addon/Pepper into Interface/AddOns
```

In game: `/pepper` shows what is saved, `/pepper probe` records which client APIs exist (into
SavedVariables, read after `/reload`).

## The ingest contract (v1)

Four places describe the same data. Change them together:

| Where | What |
|---|---|
| `addon/Pepper/Core.lua` | `PepperDB` layout (comment at the top), `PepperDB.schema` |
| `sync-agent/src/payload.ts` | reads that layout (`ADDON_SCHEMA`), builds payloads (`INGEST_VERSION`), limits |
| `web/lib/ingest/schema.ts` | **the authority**: the zod schema `/api/ingest` enforces |
| `supabase/migrations/…_wfs_init.sql` | `wfs_ingest()`, which stores a validated payload |

Guild-Muster profiles take the same road with their own reader and function:
`sync-agent/src/muster.ts` (reads `GuildMuster.lua`, one request per guild, in `musters`) →
the same zod schema → `wfs_ingest_muster()` (`…_wfs_guild_muster.sql`, keyed by
`…_wfs_muster_member_key.sql`). Its capture time is Guild-Muster's `_saved`; a newer save
replaces a guild's profiles as a whole. A profile's identity is Guild-Muster's `key` (the roster
name in lower case, `member_key` in the table), never its `name`: on Forever the name can be the
first word alone, and two members can share it. The reply always
counts `musters`, so an agent can tell an older website that drops them.

- Characters are keyed by the player **GUID**: Forever's realm names are empty. `world` is the
  realm, or the ruleset standing in for it ("PvE", "Hardcore"…).
- Every section (info, equipped, bags, bank, mail) and every roster carries its own
  `capturedAt` (server time, seconds). `wfs_ingest()` replaces a stored one only with a newer
  one: re-sending a file changes nothing, and an older file never overwrites a newer one.
- `web/lib/ingest/contract.test.ts` runs the agent on the addon's own output (and on the
  made-up `sync-agent/test/fixtures/guildmuster.lua`)
  (`sync-agent/test/fixtures/addon-output.lua`, written by `addon/tests/run.py`) and checks the
  server accepts it unchanged; `web/lib/ingest/database.test.ts` stores it with `wfs_ingest()`
  in PGlite and runs `supabase/tests/rls.sql`.

## Local Supabase

Ports **549xx** (API 54921, DB 54922, Studio 54923, Mailpit 54924), edge inspector 8089. The other
Apex stacks use 543xx–548xx and 8083/8087/8088. All objects are prefixed `wfs_` so the schema can
move into a shared project.

## Cloud Supabase: apex-forge

The app uses **apex-forge** (`jctxuzupjjujdwtuqtvs`), the Apex project shared by public apps
(light-env, Enroute), each with its own prefix: here `wfs_`. Decided 2026-12-03. The URL, keys
and database password are in `forge/.forge/profile.env`; `web/.env.local` is copied from it.

- **Accounts are shared** with the other apps on that project (light-env has 2 tables there).
  Anyone with an apex-forge account can sign in here and sees only their own rows (RLS on every
  table). Sign-in is email + password (`signInWithPassword`); this app has no sign-up of its
  own, so add an account in the dashboard (Authentication → Add user) if it isn't there.
- **Migrations go in by hand**, not through a GitHub integration: over Postgres with the forge
  profile's `SUPABASE_DB_PASSWORD`, or the dashboard's SQL editor. The direct host
  (`db.<ref>.supabase.co`) is IPv6-only, which this PC lacks: use the session pooler,
  `aws-0-eu-west-1.pooler.supabase.com:5432`, user `postgres.jctxuzupjjujdwtuqtvs`. One
  transaction per migration. Never `db reset` against it. Check the result over REST with the
  secret key (`PGRST205` means a table is missing), and run `supabase/tests/rls.sql` there: it
  rolls itself back.
- Applied there so far: `20261203100000_wfs_init`, `20261203120000_wfs_raid_planner`,
  `20261203140000_wfs_guild_muster`, `20261203170000_wfs_muster_member_key` (all 2026-12-03).
  Add each new one to this line when it goes in.
- Everything here is prefixed `wfs_` and touches nothing else: no default privileges, schema
  grants or extensions. Keep it that way; other apps live in the same schema.
- A free-plan project pauses after about a week without activity; then its host stops
  resolving (as in Oct 2026) until it is restored in the dashboard.
- **Not the Apex Console's project** (`yiiftj…`): its tables are `for all to authenticated
  using (true)`, so any account there can read the console's private data.

## Conventions
- Dates: Europe/Copenhagen.
- Update `status.md` and its `Last Updated` when something changes.
- Next.js 16 with Cache Components: read `web/AGENTS.md` (the bundled docs) before writing web code.
