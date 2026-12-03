-- RLS checks for Wow Forever Sync. Runs inside one transaction and rolls back.
--   npm --prefix web run test:db      (needs `supabase start`)
-- Any failed check raises, so psql exits non-zero (ON_ERROR_STOP).

begin;

-- Two users.
insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test', 'authenticated', 'authenticated');

-- What the ingest route does with the service role: one capture for each user, then the same
-- capture again (re-reading an unchanged SavedVariables file).
insert into public.wfs_snapshots (user_id, realm, name, captured_at, data) values
  ('00000000-0000-0000-0000-00000000000a', 'Realm', 'Alice', to_timestamp(1000), '{"level": 10}'),
  ('00000000-0000-0000-0000-00000000000a', 'Realm', 'Alice', to_timestamp(2000), '{"level": 11}'),
  ('00000000-0000-0000-0000-00000000000b', 'Realm', 'Bob',   to_timestamp(1000), '{"level": 20}');

insert into public.wfs_snapshots (user_id, realm, name, captured_at, data)
values ('00000000-0000-0000-0000-00000000000a', 'Realm', 'Alice', to_timestamp(2000), '{"level": 11}')
on conflict on constraint wfs_snapshots_unique_capture do nothing;

do $$ begin
  if (select count(*) from public.wfs_snapshots) <> 3 then
    raise exception 'idempotency: a repeated capture was stored twice';
  end if;
end $$;

-- Act as user A.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

do $$ begin
  if (select count(*) from public.wfs_snapshots) <> 2 then
    raise exception 'RLS: user A should see exactly their own 2 snapshots';
  end if;
  if (select count(*) from public.wfs_characters) <> 1 then
    raise exception 'view: user A should see one character';
  end if;
  if (select (data->>'level')::int from public.wfs_characters where name = 'Alice') <> 11 then
    raise exception 'view: wfs_characters should hold the newest capture';
  end if;
end $$;

-- A cannot write snapshots directly.
do $$ begin
  begin
    insert into public.wfs_snapshots (user_id, realm, name, captured_at, data)
    values ('00000000-0000-0000-0000-00000000000a', 'Realm', 'Forged', now(), '{}');
    raise exception 'RLS: authenticated users must not insert snapshots';
  exception when insufficient_privilege then null;
  end;
end $$;

-- A can create a token for themselves (user_id defaults to auth.uid()) ...
insert into public.wfs_ingest_tokens (label, token_hash, token_prefix)
values ('desktop', repeat('a', 64), 'wfs_abcd');

-- ... but not for B.
do $$ begin
  begin
    insert into public.wfs_ingest_tokens (user_id, label, token_hash, token_prefix)
    values ('00000000-0000-0000-0000-00000000000b', 'evil', repeat('b', 64), 'wfs_evil');
    raise exception 'RLS: a user must not create tokens for someone else';
  exception when insufficient_privilege then null;
  end;
end $$;

-- A can revoke, but cannot rewrite the hash.
update public.wfs_ingest_tokens set revoked_at = now() where label = 'desktop';
do $$ begin
  begin
    update public.wfs_ingest_tokens set token_hash = repeat('c', 64) where label = 'desktop';
    raise exception 'grants: token_hash must not be updatable';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Act as user B: sees nothing of A's.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.wfs_ingest_tokens) <> 0 then
    raise exception 'RLS: user B can see user A''s tokens';
  end if;
  if exists (select 1 from public.wfs_characters where name = 'Alice') then
    raise exception 'RLS: user B can see user A''s characters';
  end if;
end $$;

-- Anonymous: nothing at all.
reset role;
set local role anon;
do $$ begin
  begin
    perform 1 from public.wfs_snapshots limit 1;
    raise exception 'grants: anon must not read snapshots';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
select 'rls.sql: all checks passed' as result;
rollback;
