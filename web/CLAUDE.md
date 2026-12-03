# CLAUDE.md — Wow Forever Sync / web

Read the root `../CLAUDE.md` first, then `AGENTS.md` here. This is Next.js 16 with Cache
Components, and its bundled docs win over memory.

@AGENTS.md

## Scope

The website: magic-link sign-in, sync tokens, the character list, and `POST /api/ingest`.

## Commands

All from `web/`:

```bash
npm run typecheck && npm run lint && npm test && npm run build   # the gate
npm run dev
npm run db:start && npm run db:status   # local Supabase; put the keys in .env.local
npm run gen:types                       # after a migration
npm run test:db                         # RLS checks (supabase/tests/rls.sql)
```

## Layout

```
proxy.ts                    session refresh on every non-API request (Next 16's middleware)
app/page.tsx                characters (wfs_characters view, RLS)
app/login/                  magic link (signInWithOtp) → app/auth/callback/route.ts
app/tokens/                 create (shown once) / revoke ingest tokens, server actions
app/api/ingest/route.ts     the agent's endpoint: bearer token → user → idempotent upsert
lib/dal.ts                  getUser(): the one auth check, React-cached per request
lib/supabase/               client / server / proxy / service (service-role: ingest only)
lib/ingest/                 the contract (zod) and token helpers, with tests
types/database.types.ts     hand-written to match the migration until gen:types runs
```

## Rules

- Auth gates use `getUser()` from `lib/dal.ts`, never `getSession()`. Server actions check it
  themselves: they are public endpoints.
- With Cache Components, anything reading cookies or searchParams sits inside `<Suspense>`.
- The service-role client is for `/api/ingest` only, and only after the token resolves to a
  user. Every other read and write goes through RLS as the signed-in user.
- A new server-side env var must be added to `next.config.ts` `env` too (Amplify).
- Tailwind only; shadcn/ui (base-nova, Base UI primitives) in `components/ui`; `@/*` alias.
