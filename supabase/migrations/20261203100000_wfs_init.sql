-- Wow Forever Sync — initial schema (ingest contract v1).
--
-- Prefix: every object is named `wfs_` so this schema can live in a shared Supabase project
-- without colliding with another app's tables, policies or functions.
--
-- Data flow: Pepper (the addon) saves PepperDB → the sync agent POSTs it to /api/ingest with an
-- ingest token → the route resolves the token to a user and calls wfs_ingest() with the
-- service role. Browsers never write game data: they read it through RLS. What they do write is
-- their own planning data (a character's role, restock targets) and their tokens.
--
-- Idempotency: every section carries the time the addon captured it, and wfs_ingest() replaces
-- a stored section only with a newer one. Re-sending an unchanged SavedVariables file changes
-- nothing, and an older file never overwrites a newer one.
--
-- Characters are keyed by the game's player GUID, not realm + name: on WoW: Forever realm names
-- are empty, and the GUID survives renames.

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

-- ── Characters ───────────────────────────────────────────────────────────────
-- Identity plus the latest `info` section (class, level, money, zone, guild…). `world` is the
-- realm name, or on Forever the ruleset standing in for it ("PvE", "Hardcore"…).
-- `role` is the player's own label, set on the website: it drives the stockpile's
-- Main / Bank Alt split.
create table public.wfs_characters (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  guid              text not null check (guid ~ '^[A-Za-z0-9-]{1,64}$'),
  name              text not null check (char_length(name) between 1 and 48),
  world             text not null check (char_length(world) between 1 and 64),
  ruleset           text check (ruleset in ('normal', 'pvp', 'rp', 'rppvp', 'hardcore')),
  region            text check (char_length(region) between 1 and 8),
  role              text not null default 'other' check (role in ('main', 'bank_alt', 'other')),
  info              jsonb check (info is null or jsonb_typeof(info) = 'object'),
  info_captured_at  timestamptz,
  first_seen_at     timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint wfs_characters_user_guid unique (user_id, guid),
  -- Lets child tables check that their user_id matches the character's.
  constraint wfs_characters_id_user unique (id, user_id)
);

alter table public.wfs_characters enable row level security;

create policy wfs_characters_select_own on public.wfs_characters
  for select to authenticated using (user_id = (select auth.uid()));

create policy wfs_characters_update_own on public.wfs_characters
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Forgetting a character (deleted in game) removes everything stored for it.
create policy wfs_characters_delete_own on public.wfs_characters
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.wfs_characters from anon, authenticated;
grant select, delete on public.wfs_characters to authenticated;
grant update (role) on public.wfs_characters to authenticated;

-- ── Character history ────────────────────────────────────────────────────────
-- Every `info` capture the website has seen: level and gold over time.
create table public.wfs_character_history (
  character_id  uuid not null,
  user_id       uuid not null,
  captured_at   timestamptz not null,
  level         smallint,
  money         bigint,
  primary key (character_id, captured_at),
  foreign key (character_id, user_id) references public.wfs_characters (id, user_id) on delete cascade
);

alter table public.wfs_character_history enable row level security;

create policy wfs_character_history_select_own on public.wfs_character_history
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.wfs_character_history from anon, authenticated;
grant select on public.wfs_character_history to authenticated;

-- ── Inventory ────────────────────────────────────────────────────────────────
-- One section per (character, location): when the addon captured it, and for mail the gold
-- waiting there. Its items are replaced as a whole whenever a newer capture arrives.
create table public.wfs_inventory_sections (
  character_id  uuid not null,
  location      text not null check (location in ('equipped', 'bags', 'bank', 'mail')),
  user_id       uuid not null,
  captured_at   timestamptz not null,
  money         bigint check (money >= 0),
  updated_at    timestamptz not null default now(),
  primary key (character_id, location),
  foreign key (character_id, user_id) references public.wfs_characters (id, user_id) on delete cascade
);

create table public.wfs_inventory_items (
  id            bigint generated always as identity primary key,
  character_id  uuid not null,
  location      text not null,
  user_id       uuid not null,
  item_id       integer not null check (item_id > 0),
  count         integer not null check (count between 1 and 1000000),
  enchant_id    integer check (enchant_id <> 0),
  suffix_id     integer check (suffix_id <> 0),
  -- Equipped items only: the inventory slot (1–19) and the tooltip's enchant line.
  slot          smallint check (slot between 1 and 19),
  enchant_text  text check (char_length(enchant_text) between 1 and 128),
  check ((location = 'equipped') = (slot is not null)),
  foreign key (character_id, location)
    references public.wfs_inventory_sections (character_id, location) on delete cascade,
  foreign key (character_id, user_id) references public.wfs_characters (id, user_id) on delete cascade
);

create index wfs_inventory_items_section_idx on public.wfs_inventory_items (character_id, location);
create index wfs_inventory_items_user_item_idx on public.wfs_inventory_items (user_id, item_id);
create unique index wfs_inventory_items_equipped_slot
  on public.wfs_inventory_items (character_id, slot) where slot is not null;

alter table public.wfs_inventory_sections enable row level security;
alter table public.wfs_inventory_items enable row level security;

create policy wfs_inventory_sections_select_own on public.wfs_inventory_sections
  for select to authenticated using (user_id = (select auth.uid()));

create policy wfs_inventory_items_select_own on public.wfs_inventory_items
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.wfs_inventory_sections from anon, authenticated;
revoke all on public.wfs_inventory_items from anon, authenticated;
grant select on public.wfs_inventory_sections to authenticated;
grant select on public.wfs_inventory_items to authenticated;

-- ── Item names ───────────────────────────────────────────────────────────────
-- What the player's own client called each item. Per user, so nobody's upload can rename
-- another player's items.
create table public.wfs_items (
  user_id      uuid not null references auth.users (id) on delete cascade,
  item_id      integer not null check (item_id > 0),
  name         text not null check (char_length(name) between 1 and 128),
  quality      smallint check (quality between 0 and 10),
  class_id     smallint check (class_id between 0 and 100),
  subclass_id  smallint check (subclass_id between 0 and 100),
  updated_at   timestamptz not null default now(),
  primary key (user_id, item_id)
);

alter table public.wfs_items enable row level security;

create policy wfs_items_select_own on public.wfs_items
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.wfs_items from anon, authenticated;
grant select on public.wfs_items to authenticated;

-- ── Guild rosters ────────────────────────────────────────────────────────────
-- A read-only copy of a guild roster, as one of the player's characters last saw it. Pepper
-- never changes guild state; officer notes are present only if that character may read them.
create table public.wfs_guild_rosters (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  world             text not null check (char_length(world) between 1 and 64),
  guild             text not null check (char_length(guild) between 1 and 64),
  region            text check (char_length(region) between 1 and 8),
  captured_at       timestamptz not null,
  captured_by       text check (captured_by ~ '^[A-Za-z0-9-]{1,64}$'),
  includes_offline  boolean,
  member_count      integer not null default 0,
  updated_at        timestamptz not null default now(),
  constraint wfs_guild_rosters_user_guild unique (user_id, world, guild),
  constraint wfs_guild_rosters_id_user unique (id, user_id)
);

create table public.wfs_guild_members (
  roster_id          uuid not null,
  user_id            uuid not null,
  position           integer not null,
  name               text not null check (char_length(name) between 1 and 64),
  guid               text check (guid ~ '^[A-Za-z0-9-]{1,64}$'),
  rank               text check (char_length(rank) between 1 and 64),
  rank_index         smallint check (rank_index between 0 and 20),
  level              smallint check (level between 1 and 200),
  class              text check (char_length(class) between 1 and 32),
  zone               text check (char_length(zone) between 1 and 128),
  note               text check (char_length(note) between 1 and 64),
  officer_note       text check (char_length(officer_note) between 1 and 64),
  online             boolean not null default false,
  last_online_hours  integer check (last_online_hours between 0 and 1000000),
  primary key (roster_id, position),
  foreign key (roster_id, user_id) references public.wfs_guild_rosters (id, user_id) on delete cascade
);

alter table public.wfs_guild_rosters enable row level security;
alter table public.wfs_guild_members enable row level security;

create policy wfs_guild_rosters_select_own on public.wfs_guild_rosters
  for select to authenticated using (user_id = (select auth.uid()));

create policy wfs_guild_rosters_delete_own on public.wfs_guild_rosters
  for delete to authenticated using (user_id = (select auth.uid()));

create policy wfs_guild_members_select_own on public.wfs_guild_members
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.wfs_guild_rosters from anon, authenticated;
revoke all on public.wfs_guild_members from anon, authenticated;
grant select, delete on public.wfs_guild_rosters to authenticated;
grant select on public.wfs_guild_members to authenticated;

-- ── Restock targets ──────────────────────────────────────────────────────────
-- How many of an item the player wants on hand, per spec: Moonkin, Tank, or either.
-- Web-only planning data: the addon and the agent never touch it.
create table public.wfs_restock_targets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_id     integer not null check (item_id > 0),
  role        text not null check (role in ('moonkin', 'tank', 'both')),
  target      integer not null check (target between 1 and 100000),
  note        text check (char_length(note) between 1 and 200),
  created_at  timestamptz not null default now(),
  constraint wfs_restock_targets_unique unique (user_id, item_id, role)
);

alter table public.wfs_restock_targets enable row level security;

create policy wfs_restock_targets_select_own on public.wfs_restock_targets
  for select to authenticated using (user_id = (select auth.uid()));

create policy wfs_restock_targets_insert_own on public.wfs_restock_targets
  for insert to authenticated with check (user_id = (select auth.uid()));

create policy wfs_restock_targets_update_own on public.wfs_restock_targets
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy wfs_restock_targets_delete_own on public.wfs_restock_targets
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.wfs_restock_targets from anon, authenticated;
grant select, delete on public.wfs_restock_targets to authenticated;
grant insert (item_id, role, target, note) on public.wfs_restock_targets to authenticated;
-- The website upserts on (item_id, role), and an upsert writes back every column it sends.
grant update (item_id, role, target, note) on public.wfs_restock_targets to authenticated;

-- ── Stockpile ────────────────────────────────────────────────────────────────
-- Everything carried, banked or in the mail (not equipped), per item, split by character role
-- and by location. security_invoker applies the caller's RLS to the tables underneath.
create view public.wfs_stockpile with (security_invoker = true) as
  select
    i.user_id,
    i.item_id,
    sum(i.count)::integer                                                    as total,
    coalesce(sum(i.count) filter (where c.role = 'main'), 0)::integer        as on_main,
    coalesce(sum(i.count) filter (where c.role = 'bank_alt'), 0)::integer    as on_bank_alt,
    coalesce(sum(i.count) filter (where c.role = 'other'), 0)::integer       as on_others,
    coalesce(sum(i.count) filter (where i.location = 'bags'), 0)::integer    as in_bags,
    coalesce(sum(i.count) filter (where i.location = 'bank'), 0)::integer    as in_bank,
    coalesce(sum(i.count) filter (where i.location = 'mail'), 0)::integer    as in_mail
  from public.wfs_inventory_items i
  join public.wfs_characters c on c.id = i.character_id
  where i.location <> 'equipped'
  group by i.user_id, i.item_id;

revoke all on public.wfs_stockpile from anon, authenticated;
grant select on public.wfs_stockpile to authenticated;

-- ── Ingest ───────────────────────────────────────────────────────────────────
-- Stores one validated payload (web/lib/ingest/schema.ts) for one user, in one transaction.
-- A section, roster or info block replaces the stored one only if it was captured later; an
-- equal or older one counts as unchanged. Returns what happened, for the agent's log.
--
-- Only the service role may call it: it takes the user id as an argument, so anyone else
-- could write into another user's data. /api/ingest calls it after resolving the token.
create function public.wfs_ingest(p_user_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_character     jsonb;
  v_section       jsonb;
  v_guild         jsonb;
  v_location      text;
  v_character_id  uuid;
  v_roster_id     uuid;
  v_captured_at   timestamptz;
  v_rows          integer;
  v_characters    integer := 0;
  v_stored        integer := 0;
  v_unchanged     integer := 0;
  v_rosters       integer := 0;
  v_rosters_same  integer := 0;
  v_items         integer := 0;
begin
  if p_user_id is null then
    raise exception 'wfs_ingest: p_user_id is required';
  end if;
  if p_payload is null or (p_payload ->> 'v') is distinct from '1' then
    raise exception 'wfs_ingest: unsupported payload version %', p_payload ->> 'v';
  end if;

  -- Characters, and their sections.
  for v_character in select value from jsonb_array_elements(coalesce(p_payload -> 'characters', '[]')) loop
    v_characters := v_characters + 1;

    insert into public.wfs_characters (user_id, guid, name, world, ruleset, region)
    values (
      p_user_id,
      v_character ->> 'guid',
      v_character ->> 'name',
      v_character ->> 'world',
      v_character ->> 'ruleset',
      v_character ->> 'region'
    )
    on conflict (user_id, guid) do nothing;

    -- Lock the character, so two uploads of it at once apply one after the other.
    select id into strict v_character_id
    from public.wfs_characters
    where user_id = p_user_id and guid = v_character ->> 'guid'
    for update;

    -- Info carries the identity with it: a newer capture may bring a new name or world.
    if v_character ? 'info' then
      v_captured_at := to_timestamp((v_character -> 'info' ->> 'capturedAt')::bigint);

      update public.wfs_characters set
        name = v_character ->> 'name',
        world = v_character ->> 'world',
        ruleset = v_character ->> 'ruleset',
        region = v_character ->> 'region',
        info = (v_character -> 'info') - 'capturedAt',
        info_captured_at = v_captured_at,
        updated_at = now()
      where id = v_character_id
        and (info_captured_at is null or info_captured_at < v_captured_at);
      get diagnostics v_rows = row_count;
      if v_rows > 0 then v_stored := v_stored + 1; else v_unchanged := v_unchanged + 1; end if;

      insert into public.wfs_character_history (character_id, user_id, captured_at, level, money)
      values (
        v_character_id,
        p_user_id,
        v_captured_at,
        (v_character -> 'info' ->> 'level')::smallint,
        (v_character -> 'info' ->> 'money')::bigint
      )
      on conflict do nothing;
    end if;

    foreach v_location in array array['equipped', 'bags', 'bank', 'mail'] loop
      v_section := v_character -> v_location;
      continue when v_section is null;
      v_captured_at := to_timestamp((v_section ->> 'capturedAt')::bigint);

      insert into public.wfs_inventory_sections as s (character_id, location, user_id, captured_at, money)
      values (v_character_id, v_location, p_user_id, v_captured_at, (v_section ->> 'money')::bigint)
      on conflict (character_id, location) do update set
        captured_at = excluded.captured_at,
        money = excluded.money,
        updated_at = now()
      where s.captured_at < excluded.captured_at;
      get diagnostics v_rows = row_count;

      if v_rows = 0 then
        v_unchanged := v_unchanged + 1;
        continue;
      end if;

      delete from public.wfs_inventory_items
      where character_id = v_character_id and location = v_location;

      insert into public.wfs_inventory_items
        (character_id, location, user_id, item_id, count, enchant_id, suffix_id, slot, enchant_text)
      select
        v_character_id,
        v_location,
        p_user_id,
        (e ->> 'id')::integer,
        coalesce((e ->> 'count')::integer, 1),
        (e ->> 'ench')::integer,
        (e ->> 'suffix')::integer,
        (e ->> 'slot')::smallint,
        e ->> 'enchText'
      from jsonb_array_elements(coalesce(v_section -> 'items', '[]')) as e;

      v_stored := v_stored + 1;
    end loop;
  end loop;

  -- Guild rosters: replaced as a whole by a newer capture.
  for v_guild in select value from jsonb_array_elements(coalesce(p_payload -> 'guilds', '[]')) loop
    v_captured_at := to_timestamp((v_guild ->> 'capturedAt')::bigint);
    v_roster_id := null;

    insert into public.wfs_guild_rosters as r
      (user_id, world, guild, region, captured_at, captured_by, includes_offline, member_count)
    values (
      p_user_id,
      v_guild ->> 'world',
      v_guild ->> 'guild',
      v_guild ->> 'region',
      v_captured_at,
      v_guild ->> 'capturedBy',
      (v_guild ->> 'includesOffline')::boolean,
      jsonb_array_length(coalesce(v_guild -> 'members', '[]'))
    )
    on conflict (user_id, world, guild) do update set
      region = excluded.region,
      captured_at = excluded.captured_at,
      captured_by = excluded.captured_by,
      includes_offline = excluded.includes_offline,
      member_count = excluded.member_count,
      updated_at = now()
    where r.captured_at < excluded.captured_at
    returning id into v_roster_id;

    if v_roster_id is null then
      v_rosters_same := v_rosters_same + 1;
      continue;
    end if;

    delete from public.wfs_guild_members where roster_id = v_roster_id;

    insert into public.wfs_guild_members
      (roster_id, user_id, position, name, guid, rank, rank_index, level, class, zone, note,
       officer_note, online, last_online_hours)
    select
      v_roster_id,
      p_user_id,
      m.position,
      m.e ->> 'name',
      m.e ->> 'guid',
      m.e ->> 'rank',
      (m.e ->> 'rankIndex')::smallint,
      (m.e ->> 'level')::smallint,
      m.e ->> 'class',
      m.e ->> 'zone',
      m.e ->> 'note',
      m.e ->> 'officerNote',
      coalesce((m.e ->> 'online')::boolean, false),
      (m.e ->> 'lastOnlineHours')::integer
    from jsonb_array_elements(coalesce(v_guild -> 'members', '[]')) with ordinality as m(e, position);

    v_rosters := v_rosters + 1;
  end loop;

  -- Item names. The newest upload wins; an unchanged name writes nothing.
  insert into public.wfs_items as it (user_id, item_id, name, quality, class_id, subclass_id)
  select distinct on ((e ->> 'id')::integer)
    p_user_id,
    (e ->> 'id')::integer,
    e ->> 'name',
    (e ->> 'quality')::smallint,
    (e ->> 'classId')::smallint,
    (e ->> 'subclassId')::smallint
  from jsonb_array_elements(coalesce(p_payload -> 'items', '[]')) as e
  order by (e ->> 'id')::integer
  on conflict (user_id, item_id) do update set
    name = excluded.name,
    quality = excluded.quality,
    class_id = excluded.class_id,
    subclass_id = excluded.subclass_id,
    updated_at = now()
  where (it.name, it.quality, it.class_id, it.subclass_id)
    is distinct from (excluded.name, excluded.quality, excluded.class_id, excluded.subclass_id);
  get diagnostics v_items = row_count;

  return jsonb_build_object(
    'characters', v_characters,
    'sections', jsonb_build_object('stored', v_stored, 'unchanged', v_unchanged),
    'rosters', jsonb_build_object('stored', v_rosters, 'unchanged', v_rosters_same),
    'items', v_items
  );
end;
$$;

revoke all on function public.wfs_ingest(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.wfs_ingest(uuid, jsonb) to service_role;

-- The service role (/api/ingest) gets its rights here rather than from Supabase's default
-- privileges, which newer projects no longer hand out. It bypasses RLS, not grants.
grant select, insert, update, delete on
  public.wfs_ingest_tokens,
  public.wfs_characters,
  public.wfs_character_history,
  public.wfs_inventory_sections,
  public.wfs_inventory_items,
  public.wfs_items,
  public.wfs_guild_rosters,
  public.wfs_guild_members,
  public.wfs_restock_targets
to service_role;
grant select on public.wfs_stockpile to service_role;
