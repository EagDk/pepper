# CLAUDE.md — Wow Forever Sync / web

Read the root `../CLAUDE.md` first, then `AGENTS.md` here. This is Next.js 16 with Cache
Components, and its bundled docs win over memory.

@AGENTS.md

## Scope

The website: email + password sign-in (an apex-forge account), sync tokens, characters (role, gear and enchants, bags, bank,
mail), the stockpile with restock targets per spec, the guild roster, the raid planner, and
`POST /api/ingest`. Every page needs a signed-in user.

## Commands

All from `web/`:

```bash
npm run typecheck && npm run lint && npm test && npm run build   # the gate
# Windows: run it from D:\…, not d:\…. With a lower-case drive letter vitest loads itself twice
# and every suite fails with "Cannot read properties of undefined (reading 'config')".
npm run dev
npm run db:start && npm run db:status   # local Supabase; put the keys in .env.local
npm run gen:types                       # after a migration
npm run test:db                         # supabase/tests/rls.sql against the local stack
```

`npm test` already runs the migration, `wfs_ingest()` and `rls.sql` in PGlite, no Docker needed:
`lib/ingest/database.test.ts`, with `supabase/tests/pglite-shim.sql` standing in for Supabase.

## Layout

```
proxy.ts                    session refresh + sign-in redirect on every non-API request
app/page.tsx                characters: role (Main / Bank alt / Other), level, gold, last saved
app/characters/[id]/        one character: gear with the enchant check, bags, bank, mail
app/characters/actions.ts   setCharacterRole (the only column a user may update)
app/stockpile/              restock targets per spec (upsert / delete) and, beside them, what is
                            on hand: consumables by kind by default (`?show=` filters)
app/guild/                  the roster, read-only, with Guild-Muster's profiles; roster-table.tsx
                            filters in the browser (level 60, raid ready, attunements, role,
                            mains), the filters in the URL
app/raids/                  raid planner: raids (times in UTC, shown in 3 zones), raiders,
                            who goes in what role and group; actions.ts holds all its writes
app/login/                  email + password (signInWithPassword), then back to `next`
app/tokens/                 create (shown once) / revoke ingest tokens, server actions
app/api/ingest/route.ts     the agent's endpoint: bearer token → user → zod → wfs_ingest(),
                            and wfs_ingest_muster() for `musters`
lib/auth-paths.ts           which paths are public (/login, /auth), the redirect, safeNext
lib/dal.ts                  getUser() (React-cached per request); requireUser() for pages
lib/data.ts                 fetchAll (past PostgREST's 1000-row cap), itemInfos
lib/restock.ts              the restock arithmetic (pure, tested)
lib/consumables.ts          what kind of consumable an item is (flask, elixir, potion, oil…) from
                            the game's item class and subclass, the name as fallback (pure, tested)
lib/raids.ts                the planner's vocabulary, composition, time zones (pure, tested)
lib/muster.ts               Guild-Muster's vocabulary (attunements, roles), the roster filters
                            and their URL form, the enchant count (pure, tested; runs in the
                            browser, so it imports schema types only: no zod there)
components/auto-select.tsx  a select that saves through a server action as it changes
lib/wow.ts, lib/wowhead.ts  game knowledge (slots, enchantable, colours); the Wowhead base URL
lib/supabase/               client / server / proxy / service (service-role: ingest only)
lib/ingest/                 the contract (zod), tokens, and tests: contract, database (PGlite)
types/database.types.ts     hand-written to match the migration until gen:types runs
```

## Rules

- Auth gates use `getUser()` from `lib/dal.ts`, never `getSession()`. Two layers: the proxy
  redirects signed-out visitors to `/login?next=…` (only `/login` is public;
  `/api` is outside the proxy), and every page calls `requireUser()` itself. Server actions
  check `getUser()` themselves: they are public endpoints.
- Sign-in is email + password and nothing else: no sign-up, no email links, no OAuth.
  `signInWithPassword` never creates a user. Accounts are shared with the other apps on
  apex-forge, so RLS, not sign-in, is what keeps one user's data from another (root
  `CLAUDE.md`, *Cloud Supabase*). A wrong password and an unknown address get the same answer.
- `next` (the page the proxy came from) rides in a hidden form field; `safeNext()` keeps the
  redirect on-site.
- With Cache Components, anything reading cookies, `params` or `searchParams` sits inside
  `<Suspense>`: pages pass the promise down to the component that awaits it.
- The service-role client is for `/api/ingest` only, and only after the token resolves to a
  user. Every other read and write goes through RLS as the signed-in user.
- Game data is written only by `wfs_ingest()`, and Guild-Muster profiles only by
  `wfs_ingest_muster()`. Users may read it, set a character's role, and delete a character,
  roster or Guild-Muster guild; the migrations' grants hold that line and `rls.sql` checks it.
- The guild page never shows or selects `wfs_guild_members.zone` (where members are).
- Guild-Muster profiles join the roster on Guild-Muster's key: `member_key` =
  `memberKey(roster name)` (ASCII lower case, as Lua's `string.lower`). Never on the profile's
  `name`, which can be the first word alone; and not by a foreign key, as the two addons save at
  different times.
- Planning data (character roles, restock targets, the raid planner) is web-only: the addon
  and the agent never write it, and `wfs_ingest()` never touches it.
- The planner is owner-only. If raiders ever get a read-only view, it must not show officer
  notes or anything from `wfs_guild_members` beyond name, level and last online.
- Raid times are stored in UTC. Forms read the time in a chosen zone (`zonedToUtc`); pages
  show `TIME_ZONES` (Copenhagen, US East, US West). Never format a raid time without a zone.
- Render code must not read the clock (`react-hooks/purity`): use `requestTime()` from
  `lib/raids.ts` after the session read.
- PostgREST returns at most 1000 rows a request: list reads that can grow use `fetchAll`.
- Item links go through `lib/wowhead.ts`. Its base URL is unverified for Forever.
- A new server-side env var must be added to `next.config.ts` `env` too (Amplify).
- Tailwind only; shadcn/ui (base-nova, Base UI primitives) in `components/ui`; `@/*` alias.
- Always dark (`<html class="dark">`): WoW's class and item colours are made for it. Fonts come
  from `next/font` as `--font-geist-sans/-mono`; the `@theme` in `globals.css` must point at
  those, never at itself (`--font-sans: var(--font-sans)` silently falls back to serif).
