-- The parts of a Supabase database our migrations rely on, for the PGlite tests only
-- (web/test/sql.test.ts). A real local stack (`npm run db:start`) has the real thing.
--
-- Supabase grants every new table and function in `public` to anon and authenticated by
-- default. Reproducing that here is the point: the migration must revoke what it does not
-- mean to expose, and the tests would not notice a missing revoke without it.

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema auth;

create table auth.users (
  id          uuid primary key,
  email       text,
  aud         text,
  role        text,
  created_at  timestamptz not null default now()
);

-- Supabase's auth.uid(): the `sub` claim of the request's JWT.
create function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;

grant usage on schema public, auth to anon, authenticated, service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
