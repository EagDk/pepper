# CLAUDE.md — Wow Forever Sync / web

Read the root `../CLAUDE.md` first, then `AGENTS.md` here. This is Next.js 16 with Cache
Components, and its bundled docs win over memory.

@AGENTS.md

## Scope

The website: magic-link sign-in, sync tokens, characters (role, gear and enchants, bags, bank,
mail), the stockpile with restock targets per spec, the guild roster, and `POST /api/ingest`.

## Commands

All from `web/`:

```bash
npm run typecheck && npm run lint && npm test && npm run build   # the gate
npm run dev
npm run db:start && npm run db:status   # local Supabase; put the keys in .env.local
npm run gen:types                       # after a migration
npm run test:db                         # supabase/tests/rls.sql against the local stack
```

`npm test` already runs the migration, `wfs_ingest()` and `rls.sql` in PGlite, no Docker needed:
`lib/ingest/database.test.ts`, with `supabase/tests/pglite-shim.sql` standing in for Supabase.

## Layout

```
proxy.ts                    session refresh on every non-API request (Next 16's middleware)
app/page.tsx                characters: role (Main / Bank alt / Other), level, gold, last saved
app/characters/[id]/        one character: gear with the enchant check, bags, bank, mail
app/characters/actions.ts   setCharacterRole (the only column a user may update)
app/stockpile/              restock targets per spec (upsert / delete) and what is on hand
app/guild/                  the roster, read-only
app/login/                  magic link (signInWithOtp) → app/auth/callback/route.ts
app/tokens/                 create (shown once) / revoke ingest tokens, server actions
app/api/ingest/route.ts     the agent's endpoint: bearer token → user → zod → wfs_ingest()
lib/dal.ts                  getUser(): the one auth check, React-cached per request
lib/data.ts                 fetchAll (past PostgREST's 1000-row cap), itemInfos
lib/restock.ts              the restock arithmetic (pure, tested)
lib/wow.ts, lib/wowhead.ts  game knowledge (slots, enchantable, colours); the Wowhead base URL
lib/supabase/               client / server / proxy / service (service-role: ingest only)
lib/ingest/                 the contract (zod), tokens, and tests: contract, database (PGlite)
types/database.types.ts     hand-written to match the migration until gen:types runs
```

## Rules

- Auth gates use `getUser()` from `lib/dal.ts`, never `getSession()`. Server actions check it
  themselves: they are public endpoints.
- With Cache Components, anything reading cookies, `params` or `searchParams` sits inside
  `<Suspense>`: pages pass the promise down to the component that awaits it.
- The service-role client is for `/api/ingest` only, and only after the token resolves to a
  user. Every other read and write goes through RLS as the signed-in user.
- Game data is written only by `wfs_ingest()`. Users may read it, set a character's role, and
  delete a character or roster; the migration's column grants hold that line and `rls.sql`
  checks it.
- Planning data (character roles, restock targets, later the raid planner) is web-only: the
  addon and the agent never write it, and `wfs_ingest()` never touches it.
- PostgREST returns at most 1000 rows a request: list reads that can grow use `fetchAll`.
- Item links go through `lib/wowhead.ts`. Its base URL is unverified for Forever.
- A new server-side env var must be added to `next.config.ts` `env` too (Amplify).
- Tailwind only; shadcn/ui (base-nova, Base UI primitives) in `components/ui`; `@/*` alias.
