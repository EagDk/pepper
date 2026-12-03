-- Wow Forever Sync — what Guild-Muster knows about guild members.
--
-- Guild-Muster is another addon, the one the guild runs. Each member who uses it shares a
-- profile with the whole guild: raid role, whether they are raid ready, attunements (ticked by
-- the player, and which of those the game confirmed), professions, their gear, and whether this
-- character is their main. The sync agent reads those profiles from Guild-Muster's account-wide
-- SavedVariables (read-only) and sends them here. Nothing officer-only: no notes, blacklist,
-- audit or ledgers. The account link Guild-Muster uses to pair alts with mains stays on the PC;
-- only the result (main, or the main's name) is sent.
--
-- Game data like a roster: written only by wfs_ingest_muster(), replaced as a whole by a newer
-- save (Guild-Muster stamps every save), readable and deletable only by the user who sent it.
-- Matched to Pepper's roster by name on the website, not by a foreign key: the two addons save
-- at different times and either may know a member the other does not yet.

create table public.wfs_muster_guilds (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  guild         text not null check (char_length(guild) between 1 and 64),
  -- When Guild-Muster last saved (its `_saved`, at logout or /reload).
  captured_at   timestamptz not null,
  member_count  integer not null default 0,
  updated_at    timestamptz not null default now(),
  constraint wfs_muster_guilds_user_guild unique (user_id, guild),
  constraint wfs_muster_guilds_id_user unique (id, user_id)
);

create table public.wfs_muster_members (
  muster_id    uuid not null,
  user_id      uuid not null,
  name         text not null check (char_length(name) between 1 and 64),
  class        text check (char_length(class) between 1 and 32),
  level        smallint check (level between 1 and 200),
  -- Main role and "can also play".
  role         text check (role in ('tank', 'healer', 'melee', 'ranged')),
  flex         text check (flex in ('tank', 'healer', 'melee', 'ranged')),
  ready        boolean not null default false,
  is_main      boolean not null default false,
  -- For an alt whose main Guild-Muster knows: the main's name.
  main_name    text check (char_length(main_name) between 1 and 64),
  -- Attunement ids ("onyxia"): ticked by the player or confirmed by the game; `verified` are
  -- the ones the game confirmed.
  attuned      text[] not null default '{}' check (cardinality(attuned) <= 8),
  verified     text[] not null default '{}',
  -- [{ name, skill, max }]
  professions  jsonb not null default '[]' check (jsonb_typeof(professions) = 'array'),
  -- [{ slot, id, ench? }], as the member last shared it, at gear_at.
  gear         jsonb not null default '[]' check (jsonb_typeof(gear) = 'array'),
  gear_at      timestamptz,
  primary key (muster_id, name),
  foreign key (muster_id, user_id) references public.wfs_muster_guilds (id, user_id) on delete cascade,
  constraint wfs_muster_members_verified_attuned check (verified <@ attuned)
);

alter table public.wfs_muster_guilds enable row level security;
alter table public.wfs_muster_members enable row level security;

create policy wfs_muster_guilds_select_own on public.wfs_muster_guilds
  for select to authenticated using (user_id = (select auth.uid()));

create policy wfs_muster_guilds_delete_own on public.wfs_muster_guilds
  for delete to authenticated using (user_id = (select auth.uid()));

create policy wfs_muster_members_select_own on public.wfs_muster_members
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.wfs_muster_guilds from anon, authenticated;
revoke all on public.wfs_muster_members from anon, authenticated;
grant select, delete on public.wfs_muster_guilds to authenticated;
grant select on public.wfs_muster_members to authenticated;

-- ── Ingest ───────────────────────────────────────────────────────────────────
-- Stores the `musters` of one validated payload (web/lib/ingest/schema.ts) for one user. A
-- guild's profiles are replaced only by a later save; an equal or older one counts as
-- unchanged. Like wfs_ingest(), only the service role may call it, and it runs with the
-- caller's rights.
create function public.wfs_ingest_muster(p_user_id uuid, p_musters jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_muster       jsonb;
  v_muster_id    uuid;
  v_captured_at  timestamptz;
  v_stored       integer := 0;
  v_unchanged    integer := 0;
begin
  if p_user_id is null then
    raise exception 'wfs_ingest_muster: p_user_id is required';
  end if;
  if p_musters is null or jsonb_typeof(p_musters) <> 'array' then
    raise exception 'wfs_ingest_muster: p_musters must be an array';
  end if;

  for v_muster in select value from jsonb_array_elements(p_musters) loop
    v_captured_at := to_timestamp((v_muster ->> 'capturedAt')::bigint);
    v_muster_id := null;

    insert into public.wfs_muster_guilds as g (user_id, guild, captured_at, member_count)
    values (
      p_user_id,
      v_muster ->> 'guild',
      v_captured_at,
      jsonb_array_length(coalesce(v_muster -> 'members', '[]'))
    )
    on conflict (user_id, guild) do update set
      captured_at = excluded.captured_at,
      member_count = excluded.member_count,
      updated_at = now()
    where g.captured_at < excluded.captured_at
    returning id into v_muster_id;

    if v_muster_id is null then
      v_unchanged := v_unchanged + 1;
      continue;
    end if;

    delete from public.wfs_muster_members where muster_id = v_muster_id;

    insert into public.wfs_muster_members
      (muster_id, user_id, name, class, level, role, flex, ready, is_main, main_name, attuned,
       verified, professions, gear, gear_at)
    select
      v_muster_id,
      p_user_id,
      e ->> 'name',
      e ->> 'class',
      (e ->> 'level')::smallint,
      e ->> 'role',
      e ->> 'flex',
      coalesce((e ->> 'ready')::boolean, false),
      coalesce((e ->> 'main')::boolean, false),
      e ->> 'mainName',
      array(select jsonb_array_elements_text(coalesce(e -> 'attuned', '[]'))),
      array(select jsonb_array_elements_text(coalesce(e -> 'verified', '[]'))),
      coalesce(e -> 'professions', '[]'),
      coalesce(e -> 'gear', '[]'),
      case when e ? 'gearAt' then to_timestamp((e ->> 'gearAt')::bigint) end
    from jsonb_array_elements(coalesce(v_muster -> 'members', '[]')) as e;

    v_stored := v_stored + 1;
  end loop;

  return jsonb_build_object('stored', v_stored, 'unchanged', v_unchanged);
end;
$$;

revoke all on function public.wfs_ingest_muster(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.wfs_ingest_muster(uuid, jsonb) to service_role;

grant select, insert, update, delete on
  public.wfs_muster_guilds,
  public.wfs_muster_members
to service_role;
