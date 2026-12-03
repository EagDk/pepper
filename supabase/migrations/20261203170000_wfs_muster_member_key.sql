-- Wow Forever Sync — Guild-Muster profiles keyed the way Guild-Muster keys them.
--
-- …140000_wfs_guild_muster keyed a guild's profiles by the profile's `name`. That is not
-- Guild-Muster's identity: on Forever, `name` can be the first word alone ("Bibos" for the roster's
-- "Bibos Hairycoos"), so a profile did not match its roster row, and two members with the same
-- first word could not both be stored. Guild-Muster keys a profile by the member's roster name in
-- lower case (its `key`); so does this table from here on. `name` stays, for showing.
--
-- Stored profiles cannot be given their key here: it is not in what was stored. They are deleted
-- (the guild rows, and with them their members) and come back whole with the agent's next upload:
-- the agent reads them from GuildMuster.lua, which this does not touch.

delete from public.wfs_muster_guilds;

alter table public.wfs_muster_members drop constraint wfs_muster_members_pkey;

alter table public.wfs_muster_members
  add column member_key text not null check (char_length(member_key) between 1 and 64);

alter table public.wfs_muster_members
  add constraint wfs_muster_members_pkey primary key (muster_id, member_key);

comment on column public.wfs_muster_members.member_key is
  'Guild-Muster''s key: the member''s roster name in lower case. The identity; name is for showing.';

-- As before, with the key stored. Same signature, rights and grants.
create or replace function public.wfs_ingest_muster(p_user_id uuid, p_musters jsonb)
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
      (muster_id, user_id, member_key, name, class, level, role, flex, ready, is_main, main_name,
       attuned, verified, professions, gear, gear_at)
    select
      v_muster_id,
      p_user_id,
      e ->> 'key',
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
