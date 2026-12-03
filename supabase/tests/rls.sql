-- RLS and grant checks for Wow Forever Sync. Runs inside one transaction and rolls back.
--   npm --prefix web run test:db      against the local stack (needs `supabase start`)
--   npm --prefix web test             in PGlite, through web/lib/ingest/database.test.ts
-- Any failed check raises, so psql exits non-zero (ON_ERROR_STOP).

begin;

-- Two users.
insert into auth.users (id, email, aud, role)
values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test', 'authenticated', 'authenticated');

-- wfs_ingest takes the user id as an argument: only the service role may run it. (It also runs
-- with the caller's rights, so a leaked grant would still meet the table grants; check both.)
do $$
declare f text;
begin
  foreach f in array array['public.wfs_ingest(uuid, jsonb)', 'public.wfs_ingest_muster(uuid, jsonb)'] loop
    if has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute') then
      raise exception 'grants: only the service role may execute %', f;
    end if;
    if not has_function_privilege('service_role', f, 'execute') then
      raise exception 'grants: the service role must be able to execute %', f;
    end if;
  end loop;
end $$;

-- user_id always comes from auth.uid(). RLS would refuse another user's id anyway; the grant
-- is checked on its own so neither layer quietly depends on the other.
do $$
declare t text;
begin
  foreach t in array array['wfs_ingest_tokens', 'wfs_restock_targets', 'wfs_raiders', 'wfs_raids', 'wfs_raid_slots'] loop
    if has_column_privilege('authenticated', 'public.' || t, 'user_id', 'INSERT')
       or has_column_privilege('authenticated', 'public.' || t, 'user_id', 'UPDATE') then
      raise exception 'grants: authenticated users must not set user_id on %', t;
    end if;
  end loop;
end $$;

-- What /api/ingest does once the token resolves: store a payload as the service role.
set local role service_role;

select public.wfs_ingest('00000000-0000-0000-0000-00000000000a', $json${
  "v": 1,
  "characters": [{
    "guid": "Player-1-0000000A", "name": "Alice Moon", "world": "PvE",
    "info": { "capturedAt": 1796281805, "class": "DRUID", "level": 60, "money": 100 },
    "equipped": { "capturedAt": 1796281805, "items": [{ "slot": 5, "id": 16897, "ench": 1891 }] },
    "bags": { "capturedAt": 1796281805, "items": [{ "id": 13444, "count": 5 }] }
  }],
  "guilds": [{
    "world": "PvE", "guild": "DGG", "capturedAt": 1796281805,
    "members": [{ "name": "Alice Moon", "online": true, "officerNote": "officers only" }]
  }],
  "items": [{ "id": 13444, "name": "Major Mana Potion", "quality": 1, "classId": 0 }]
}$json$::jsonb);

select public.wfs_ingest('00000000-0000-0000-0000-00000000000b', $json${
  "v": 1,
  "characters": [{
    "guid": "Player-1-0000000B", "name": "Bob Stone", "world": "PvE",
    "bags": { "capturedAt": 1796281805, "items": [{ "id": 13444, "count": 7 }] }
  }],
  "guilds": [],
  "items": []
}$json$::jsonb);

-- Guild-Muster profiles for A.
select public.wfs_ingest_muster('00000000-0000-0000-0000-00000000000a', $json$[{
  "guild": "DGG", "capturedAt": 1796281805,
  "members": [{ "key": "mira dawn", "name": "Mira Dawn", "ready": true, "main": true, "role": "healer",
                "attuned": ["onyxia"], "verified": ["onyxia"], "professions": [], "gear": [] }]
}]$json$::jsonb);

reset role;

-- ── User A ───────────────────────────────────────────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

do $$ begin
  if (select count(*) from public.wfs_characters) <> 1 then
    raise exception 'RLS: user A should see exactly their own character';
  end if;
  if (select count(*) from public.wfs_inventory_items) <> 2 then
    raise exception 'RLS: user A should see their own 2 inventory rows';
  end if;
  if (select total from public.wfs_stockpile where item_id = 13444) <> 5 then
    raise exception 'view: user A''s stockpile should count only their own potions';
  end if;
  if (select count(*) from public.wfs_guild_members) <> 1 then
    raise exception 'RLS: user A should see their own roster';
  end if;
  if (select count(*) from public.wfs_muster_members) <> 1 or (select count(*) from public.wfs_muster_guilds) <> 1 then
    raise exception 'RLS: user A should see their own Guild-Muster profiles';
  end if;
end $$;

-- Guild-Muster profiles are game data: A reads them, but cannot write them.
do $$ begin
  begin
    update public.wfs_muster_members set ready = false;
    raise exception 'grants: authenticated users must not update Guild-Muster profiles';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.wfs_muster_guilds (user_id, guild, captured_at)
    values ('00000000-0000-0000-0000-00000000000a', 'Forged', now());
    raise exception 'grants: authenticated users must not insert Guild-Muster guilds';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.wfs_ingest_muster('00000000-0000-0000-0000-00000000000b', '[]'::jsonb);
    raise exception 'grants: authenticated users must not call wfs_ingest_muster';
  exception when insufficient_privilege then null;
  end;
end $$;

-- A labels their character; the stockpile follows.
update public.wfs_characters set role = 'main' where guid = 'Player-1-0000000A';
do $$ begin
  if (select on_main from public.wfs_stockpile where item_id = 13444) <> 5 then
    raise exception 'view: the stockpile should count a main''s items as on_main';
  end if;
end $$;

-- ... but cannot rewrite what the game reported.
do $$ begin
  begin
    update public.wfs_characters set name = 'Forged' where guid = 'Player-1-0000000A';
    raise exception 'grants: a character''s name must not be updatable';
  exception when insufficient_privilege then null;
  end;
end $$;

-- A cannot write game data directly, nor call the ingest function.
do $$ begin
  begin
    insert into public.wfs_characters (user_id, guid, name, world)
    values ('00000000-0000-0000-0000-00000000000a', 'Player-1-1', 'Forged', 'PvE');
    raise exception 'grants: authenticated users must not insert characters';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.wfs_ingest('00000000-0000-0000-0000-00000000000b', '{"v":1}'::jsonb);
    raise exception 'grants: authenticated users must not call wfs_ingest';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.wfs_inventory_items;
    raise exception 'grants: authenticated users must not delete inventory rows';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Restock targets: A's own, and only A's.
insert into public.wfs_restock_targets (item_id, role, target) values (13444, 'moonkin', 20);
update public.wfs_restock_targets set target = 30 where item_id = 13444;
-- The website's upsert, as PostgREST runs it.
insert into public.wfs_restock_targets (item_id, role, target, note) values (13444, 'moonkin', 40, 'raid night')
on conflict (user_id, item_id, role) do update set
  item_id = excluded.item_id, role = excluded.role, target = excluded.target, note = excluded.note;
do $$ begin
  if (select target from public.wfs_restock_targets where item_id = 13444 and role = 'moonkin') <> 40 then
    raise exception 'restock: the upsert should change the existing target';
  end if;
end $$;
do $$ begin
  begin
    insert into public.wfs_restock_targets (user_id, item_id, role, target)
    values ('00000000-0000-0000-0000-00000000000b', 13444, 'tank', 5);
    raise exception 'RLS: a user must not create restock targets for someone else';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Tokens: A can create one for themselves (user_id defaults to auth.uid()) ...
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

-- ── User B: sees nothing of A's ──────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.wfs_ingest_tokens) <> 0 then
    raise exception 'RLS: user B can see user A''s tokens';
  end if;
  if exists (select 1 from public.wfs_characters where guid = 'Player-1-0000000A') then
    raise exception 'RLS: user B can see user A''s characters';
  end if;
  if (select total from public.wfs_stockpile where item_id = 13444) <> 7 then
    raise exception 'RLS: user B''s stockpile should hold only their own 7 potions';
  end if;
  if exists (select 1 from public.wfs_guild_members) or exists (select 1 from public.wfs_guild_rosters) then
    raise exception 'RLS: user B can see user A''s guild roster (and its officer notes)';
  end if;
  if exists (select 1 from public.wfs_items) or exists (select 1 from public.wfs_restock_targets) then
    raise exception 'RLS: user B can see user A''s items or restock targets';
  end if;
  if exists (select 1 from public.wfs_muster_guilds) or exists (select 1 from public.wfs_muster_members) then
    raise exception 'RLS: user B can see user A''s Guild-Muster profiles';
  end if;
end $$;

-- B's delete of A's Guild-Muster guild matches no row.
delete from public.wfs_muster_guilds;

-- B's update of A's role matches no row.
update public.wfs_characters set role = 'bank_alt' where guid = 'Player-1-0000000A';

-- ── User A forgets their character: everything stored for it goes ────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
do $$ begin
  if (select role from public.wfs_characters where guid = 'Player-1-0000000A') <> 'main' then
    raise exception 'RLS: user B changed user A''s character';
  end if;
end $$;
delete from public.wfs_characters where guid = 'Player-1-0000000A';
do $$ begin
  if exists (select 1 from public.wfs_inventory_items)
     or exists (select 1 from public.wfs_inventory_sections)
     or exists (select 1 from public.wfs_character_history) then
    raise exception 'cascade: deleting a character should delete its inventory and history';
  end if;
end $$;

-- A's Guild-Muster profiles survived B's delete; A deletes them, and the members go too.
do $$ begin
  if (select count(*) from public.wfs_muster_guilds) <> 1 then
    raise exception 'RLS: user B deleted user A''s Guild-Muster guild';
  end if;
end $$;
delete from public.wfs_muster_guilds where guild = 'DGG';
do $$ begin
  if exists (select 1 from public.wfs_muster_members) then
    raise exception 'cascade: deleting a Guild-Muster guild should delete its profiles';
  end if;
end $$;

-- ── Raid planner: A plans a raid ─────────────────────────────────────────────
-- (Still user A.)
insert into public.wfs_raiders (name, class, region, experience, role)
values ('Alice Moon', 'DRUID', 'EU', 'veteran', 'ranged'), ('Mira Dawn', 'PRIEST', 'US', 'learning', 'healer');
insert into public.wfs_raids (instance, title, starts_at, size)
values ('mc', 'Tuesday MC', '2026-12-08 19:00+00', 40);
insert into public.wfs_raid_slots (raid_id, raider_id, role, group_no)
select r.id, p.id, p.role, 1 from public.wfs_raids r, public.wfs_raiders p where r.title = 'Tuesday MC';
update public.wfs_raid_slots set status = 'tentative'
where raider_id = (select id from public.wfs_raiders where name = 'Mira Dawn');
select set_config('test.a_raider', (select id::text from public.wfs_raiders where name = 'Alice Moon'), true);
select set_config('test.a_raid', (select id::text from public.wfs_raids where title = 'Tuesday MC'), true);

do $$ begin
  if (select count(*) from public.wfs_raid_slots) <> 2 then
    raise exception 'planner: user A should have 2 raiders in their raid';
  end if;
  begin
    update public.wfs_raiders set name = 'Renamed' where name = 'Alice Moon';
    raise exception 'grants: a raider''s name must not be updatable (it is the roster match)';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ── Raid planner: B sees none of it, and cannot borrow A's raider ────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
insert into public.wfs_raids (instance, title, starts_at, size) values ('zg', 'B raid', '2026-12-09 19:00+00', 20);
insert into public.wfs_raiders (name) values ('Bob Stone');

do $$ begin
  if (select count(*) from public.wfs_raiders) <> 1 or exists (select 1 from public.wfs_raid_slots)
     or (select count(*) from public.wfs_raids) <> 1 then
    raise exception 'RLS: user B can see user A''s raid planner';
  end if;
  -- Even knowing the ids: A's raider in B's raid, or B's slot in A's raid.
  begin
    insert into public.wfs_raid_slots (raid_id, raider_id)
    select id, current_setting('test.a_raider')::uuid from public.wfs_raids where title = 'B raid';
    raise exception 'planner: user B put user A''s raider in their raid';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.wfs_raid_slots (raid_id, raider_id)
    select current_setting('test.a_raid')::uuid, id from public.wfs_raiders where name = 'Bob Stone';
    raise exception 'planner: user B added their raider to user A''s raid';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.wfs_raids (user_id, instance, starts_at, size)
    values ('00000000-0000-0000-0000-00000000000a', 'mc', now(), 40);
    raise exception 'grants: a raid''s user_id must not be settable';
  exception when insufficient_privilege then null;
  end;
end $$;

-- B's delete of A's raid matches no row.
delete from public.wfs_raids where id = current_setting('test.a_raid')::uuid;

-- ── Raid planner: A deletes the raid, and its slots go with it ───────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
do $$ begin
  if not exists (select 1 from public.wfs_raids where title = 'Tuesday MC') then
    raise exception 'RLS: user B deleted user A''s raid';
  end if;
end $$;
delete from public.wfs_raids where title = 'Tuesday MC';
do $$ begin
  if exists (select 1 from public.wfs_raid_slots) then
    raise exception 'cascade: deleting a raid should delete its slots';
  end if;
  if (select count(*) from public.wfs_raiders) <> 2 then
    raise exception 'cascade: deleting a raid must keep the raiders';
  end if;
end $$;

-- ── Anonymous: nothing at all ────────────────────────────────────────────────
reset role;
set local role anon;
do $$ begin
  begin
    perform 1 from public.wfs_raids limit 1;
    raise exception 'grants: anon must not read raids';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.wfs_characters limit 1;
    raise exception 'grants: anon must not read characters';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.wfs_stockpile limit 1;
    raise exception 'grants: anon must not read the stockpile';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.wfs_muster_members limit 1;
    raise exception 'grants: anon must not read Guild-Muster profiles';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.wfs_ingest('00000000-0000-0000-0000-00000000000a', '{"v":1}'::jsonb);
    raise exception 'grants: anon must not call wfs_ingest';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
select 'rls.sql: all checks passed' as result;
rollback;
