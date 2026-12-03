-- Wow Forever Sync — raid planner.
--
-- The player's own planning data: who raids (with an experience tag, a usual role and whether
-- they play from the EU or the US), which raids are planned, and who goes, in what role and
-- group. One guild on a US server, raiders in both time zones; times are stored in UTC.
--
-- Web-only: Pepper and the sync agent never write it, and wfs_ingest() never touches it.
-- Owner-only for now. If raiders ever get a read-only view, it must not include officer notes
-- (those live in wfs_guild_members, which this schema does not copy).

-- ── Raiders ──────────────────────────────────────────────────────────────────
-- People the player plans with. Usually added from the guild roster (matched by name when
-- shown), but anyone can be added by hand.
create table public.wfs_raiders (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 64),
  class       text check (class in ('DRUID', 'HUNTER', 'MAGE', 'PALADIN', 'PRIEST', 'ROGUE', 'SHAMAN', 'WARLOCK', 'WARRIOR')),
  region      text check (region in ('EU', 'US')),
  experience  text check (experience in ('veteran', 'experienced', 'learning', 'alt')),
  role        text check (role in ('tank', 'healer', 'melee', 'ranged')),
  note        text check (char_length(note) between 1 and 200),
  created_at  timestamptz not null default now(),
  constraint wfs_raiders_user_name unique (user_id, name),
  constraint wfs_raiders_id_user unique (id, user_id)
);

-- ── Raids ────────────────────────────────────────────────────────────────────
create table public.wfs_raids (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  instance    text not null check (instance in ('mc', 'ony', 'bwl', 'zg', 'aq20', 'aq40', 'naxx', 'other')),
  title       text check (char_length(title) between 1 and 80),
  starts_at   timestamptz not null,
  size        smallint not null check (size in (10, 20, 40)),
  note        text check (char_length(note) between 1 and 500),
  created_at  timestamptz not null default now(),
  constraint wfs_raids_id_user unique (id, user_id)
);

create index wfs_raids_user_start_idx on public.wfs_raids (user_id, starts_at);

-- ── Who goes ─────────────────────────────────────────────────────────────────
-- One row per raider in a raid. The composite foreign keys make the raid and the raider
-- belong to the same user as the row: nobody can put someone else's raider in their raid.
-- Five per group is checked by the website when it assigns one.
create table public.wfs_raid_slots (
  raid_id     uuid not null,
  raider_id   uuid not null,
  user_id     uuid not null default auth.uid(),
  status      text not null default 'confirmed' check (status in ('confirmed', 'tentative', 'bench', 'absent')),
  role        text check (role in ('tank', 'healer', 'melee', 'ranged')),
  group_no    smallint check (group_no between 1 and 8),
  note        text check (char_length(note) between 1 and 200),
  primary key (raid_id, raider_id),
  foreign key (raid_id, user_id) references public.wfs_raids (id, user_id) on delete cascade,
  foreign key (raider_id, user_id) references public.wfs_raiders (id, user_id) on delete cascade
);

create index wfs_raid_slots_raider_idx on public.wfs_raid_slots (raider_id);

-- ── RLS: the owner, for everything ───────────────────────────────────────────
alter table public.wfs_raiders enable row level security;
alter table public.wfs_raids enable row level security;
alter table public.wfs_raid_slots enable row level security;

create policy wfs_raiders_own on public.wfs_raiders
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy wfs_raids_own on public.wfs_raids
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy wfs_raid_slots_own on public.wfs_raid_slots
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Column grants: user_id always comes from auth.uid(), and ids never change.
revoke all on public.wfs_raiders, public.wfs_raids, public.wfs_raid_slots from anon, authenticated;

grant select, delete on public.wfs_raiders, public.wfs_raids, public.wfs_raid_slots to authenticated;
grant insert (name, class, region, experience, role, note) on public.wfs_raiders to authenticated;
grant update (class, region, experience, role, note) on public.wfs_raiders to authenticated;
grant insert (instance, title, starts_at, size, note) on public.wfs_raids to authenticated;
grant update (instance, title, starts_at, size, note) on public.wfs_raids to authenticated;
grant insert (raid_id, raider_id, status, role, group_no, note) on public.wfs_raid_slots to authenticated;
grant update (status, role, group_no, note) on public.wfs_raid_slots to authenticated;

grant select, insert, update, delete on public.wfs_raiders, public.wfs_raids, public.wfs_raid_slots to service_role;
