-- Midway database setup.
-- Paste this whole file into Supabase > SQL Editor > New query, and click Run.
-- It is safe to run again.

create extension if not exists pgcrypto;

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  title text check (title is null or char_length(title) <= 80),
  created_at timestamptz not null default now()
);

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  label text not null check (char_length(label) between 1 and 300),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  created_at timestamptz not null default now()
);

create index if not exists participants_session_idx on public.participants (session_id, created_at);

-- Lock the tables. Row level security with no policies means the public
-- (anon) key cannot read or write them directly. Everything goes through the
-- functions below, which all require the session id. Without the link, a
-- session's addresses cannot be listed or found.
alter table public.sessions enable row level security;
alter table public.participants enable row level security;
revoke all on public.sessions from anon, authenticated;
revoke all on public.participants from anon, authenticated;

create or replace function public.create_session(p_title text default null)
returns uuid
language sql
security definer
set search_path = public
as $$
  insert into sessions (title) values (nullif(btrim(p_title), '')) returning id;
$$;

create or replace function public.get_session(p_session uuid)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object(
    'id', s.id,
    'title', s.title,
    'participants', coalesce(
      (select json_agg(json_build_object(
          'id', p.id, 'name', p.name, 'label', p.label,
          'lat', p.lat, 'lng', p.lng, 'created_at', p.created_at
        ) order by p.created_at)
       from participants p where p.session_id = s.id),
      '[]'::json)
  )
  from sessions s
  where s.id = p_session;
$$;

create or replace function public.add_participant(
  p_session uuid, p_name text, p_label text, p_lat double precision, p_lng double precision
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row participants;
begin
  if not exists (select 1 from sessions where id = p_session) then
    raise exception 'This meetup no longer exists.';
  end if;
  if (select count(*) from participants where session_id = p_session) >= 20 then
    raise exception 'A meetup can have up to 20 people.';
  end if;
  insert into participants (session_id, name, label, lat, lng)
  values (p_session, btrim(p_name), p_label, p_lat, p_lng)
  returning * into v_row;
  return json_build_object(
    'id', v_row.id, 'name', v_row.name, 'label', v_row.label,
    'lat', v_row.lat, 'lng', v_row.lng, 'created_at', v_row.created_at
  );
end;
$$;

create or replace function public.remove_participant(p_session uuid, p_participant uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from participants where id = p_participant and session_id = p_session;
$$;

revoke all on function public.create_session(text) from public;
revoke all on function public.get_session(uuid) from public;
revoke all on function public.add_participant(uuid, text, text, double precision, double precision) from public;
revoke all on function public.remove_participant(uuid, uuid) from public;
grant execute on function public.create_session(text) to anon, authenticated;
grant execute on function public.get_session(uuid) to anon, authenticated;
grant execute on function public.add_participant(uuid, text, text, double precision, double precision) to anon, authenticated;
grant execute on function public.remove_participant(uuid, uuid) to anon, authenticated;

-- Optional clean-up: delete meetups older than 30 days. Supabase > Database >
-- Extensions > enable pg_cron, then run:
--   select cron.schedule('midway-cleanup', '0 4 * * *',
--     $$delete from public.sessions where created_at < now() - interval '30 days'$$);
