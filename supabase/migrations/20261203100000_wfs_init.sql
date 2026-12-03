-- Wow Forever Sync — initial schema.
--
-- Prefix: every object is named `wfs_` so this schema can live in a shared Supabase project
-- without colliding with another app's tables, policies or functions.
--
-- Data flow: the sync agent POSTs snapshots to /api/ingest with an ingest token. The route
-- resolves the token to a user with the service-role client, then writes snapshots for that
-- user only. Browsers never write snapshots: they read them through RLS.

-- ── Ingest tokens ────────────────────────────────────────────────────────────
-- A long-lived credential for one sync agent. Only the SHA-256 of the token is stored; the
-- token itself is shown once, when it is created.
create table public.wfs_ingest_tokens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  label         text not null check (char_length(label) between 1 and 64),
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  token_prefix  text not null check (char_length(token_prefix) between 4 and 16),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);

create index wfs_ingest_tokens_user_idx on public.wfs_ingest_tokens (user_id, created_at desc);

alter table public.wfs_ingest_tokens enable row level security;

create policy wfs_ingest_tokens_select_own on public.wfs_ingest_tokens
  for select to authenticated using (user_id = (select auth.uid()));

create policy wfs_ingest_tokens_insert_own on public.wfs_ingest_tokens
  for insert to authenticated with check (user_id = (select auth.uid()));

-- Revoking is an update of revoked_at. Column grants below keep the other columns read-only.
create policy wfs_ingest_tokens_update_own on public.wfs_ingest_tokens
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy wfs_ingest_tokens_delete_own on public.wfs_ingest_tokens
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.wfs_ingest_tokens from anon, authenticated;
grant select, delete on public.wfs_ingest_tokens to authenticated;
grant insert (label, token_hash, token_prefix) on public.wfs_ingest_tokens to authenticated;
grant update (revoked_at) on public.wfs_ingest_tokens to authenticated;

-- ── Snapshots ────────────────────────────────────────────────────────────────
-- One row per (character, moment the addon captured it). Re-reading the same SavedVariables
-- file produces the same (realm, name, captured_at), which the unique key turns into a no-op:
-- that is what makes ingest idempotent.
create table public.wfs_snapshots (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  realm        text not null check (char_length(realm) between 1 and 64),
  name         text not null check (char_length(name) between 1 and 32),
  captured_at  timestamptz not null,
  data         jsonb not null check (jsonb_typeof(data) = 'object'),
  received_at  timestamptz not null default now(),
  constraint wfs_snapshots_unique_capture unique (user_id, realm, name, captured_at)
);

alter table public.wfs_snapshots enable row level security;

create policy wfs_snapshots_select_own on public.wfs_snapshots
  for select to authenticated using (user_id = (select auth.uid()));

create policy wfs_snapshots_delete_own on public.wfs_snapshots
  for delete to authenticated using (user_id = (select auth.uid()));

-- No insert/update policy: only /api/ingest writes, with the service role, after it has
-- resolved the ingest token to a user.
revoke all on public.wfs_snapshots from anon, authenticated;
grant select, delete on public.wfs_snapshots to authenticated;

-- ── Latest snapshot per character ────────────────────────────────────────────
-- security_invoker makes the view apply the caller's RLS on wfs_snapshots.
create view public.wfs_characters with (security_invoker = true) as
  select distinct on (s.user_id, s.realm, s.name)
    s.user_id,
    s.realm,
    s.name,
    s.captured_at,
    s.received_at,
    s.data
  from public.wfs_snapshots s
  order by s.user_id, s.realm, s.name, s.captured_at desc;

revoke all on public.wfs_characters from anon, authenticated;
grant select on public.wfs_characters to authenticated;
