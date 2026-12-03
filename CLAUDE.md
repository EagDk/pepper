# Wow Forever Sync

Solo monorepo bridging WoW ("WoW Forever") `SavedVariables` data to a Next.js App Router web app on AWS backed by Supabase Auth + Postgres.

**Archetype:** Satellite (Apex) · **Status:** 🟡 INITIALIZING (see `status.md`)

## Repo Layout
- `addon/` — WoW Lua addon source (linked into WoW `Interface/AddOns/`).
- `sync-agent/` — Local file watcher that parses `SavedVariables/*.lua` into JSON and POSTs to `/api/ingest`.
- `web/` — Next.js App Router app deployed to AWS (`@supabase/ssr` + Postgres RLS).
- `scripts/` — Helper scripts (linking addon, local dev/sync utilities).

Also at the root: `supabase/` (migrations, `config.jsonc`, RLS tests) and `amplify.yml`.
Each subproject has its own `CLAUDE.md`; read it before working there.

## Core Architecture Rules
- Addons cannot make network calls; data flows Lua `SavedVariables` -> local `sync-agent` -> `POST /api/ingest` -> Supabase Postgres.
- Never commit `.env*`, secrets, service-role keys, ingest tokens, or local `SavedVariables` dumps.
- Always design ingest payloads to be idempotent/deduplicated so re-reading a `SavedVariables` file does not duplicate records.
- In `web/`, use `@supabase/ssr` cookie handling (`getAll`/`setAll`) and validate users on the server with `supabase.auth.getUser()` (never trust `getSession()` for auth gates).
- Keep Supabase tables behind Row-Level Security (RLS) scoped to the authenticated user.

## Verification & Workflow
- Before finishing any change in `web/`, run typecheck, lint, and build commands from `web/` and fix any errors.
- Before finishing any change in `sync-agent/`, run its test/typecheck/build command and verify malformed/empty Lua inputs are handled safely.
- For changes touching more than ~3 files or schema/API contracts, propose a short plan before editing code.
- Never run destructive database or git commands without explicit confirmation.

## Commands

```bash
# web/
npm run dev | build | lint | typecheck | test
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
./scripts/link-addon.ps1   # junction addon/WowForeverSync into Interface/AddOns
```

## The ingest contract

Three places describe the same data. Change them together:

| Where | What |
|---|---|
| `addon/WowForeverSync/Core.lua` | `WowForeverSyncDB` layout, `SCHEMA` |
| `sync-agent/src/payload.ts` | reads that layout (`ADDON_SCHEMA`), builds the payload (`INGEST_VERSION`) |
| `web/lib/ingest/schema.ts` | the authority: zod schema `/api/ingest` enforces |

`web/lib/ingest/contract.test.ts` runs the agent's parser and payload builder on the addon's own
output (`sync-agent/test/fixtures/addon-output.lua`, written by `addon/tests/run.py`) and checks
the server accepts it unchanged. Idempotency rests on `(user, realm, name, capturedAt)`, unique
in `wfs_snapshots`.

## Local Supabase

Ports **549xx** (API 54921, DB 54922, Studio 54923, Mailpit 54924), edge inspector 8089. The other
Apex stacks use 543xx–548xx and 8083/8087/8088. All objects are prefixed `wfs_` so the schema can
move into a shared project.

No cloud project exists yet. It needs its own: not the Apex Console's (private data, must never
take public signups), and not apex-forge (its host stopped resolving in Oct 2026).

## Conventions
- Dates: Europe/Copenhagen.
- Update `status.md` and its `Last Updated` when something changes.
- Next.js 16 with Cache Components: read `web/AGENTS.md` (the bundled docs) before writing web code.
