-- Midwaze: 4-digit room codes, required meetup names, rate limits, and
-- removal of empty meetups after 5 minutes.
-- Paste this whole file into Supabase > SQL Editor > New query, and click Run.
-- It is safe to run again. Run it after supabase/schema.sql.

-- ---------------------------------------------------------------- room codes
alter table public.sessions add column if not exists code text;
do $$ begin
  alter table public.sessions add constraint sessions_code_format check (code ~ '^[0-9]{4}$');
exception when duplicate_object then null; end $$;
create unique index if not exists sessions_code_key on public.sessions (code);

-- ---------------------------------------------------------------- rate limits
-- One row per (who, what, time window). Counting happens inside the functions
-- below, so it can't be skipped by calling the database directly.
create table if not exists public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

-- The caller's IP, as seen by Supabase's gateway.
create or replace function public._client_ip()
returns text
language sql
stable
set search_path = public
as $$
  select coalesce(
    nullif(current_setting('request.headers', true)::json->>'cf-connecting-ip', ''),
    nullif(btrim(split_part(current_setting('request.headers', true)::json->>'x-forwarded-for', ',', 1)), ''),
    'unknown'
  );
$$;

-- Counts one hit for p_key and refuses once there are more than p_limit in the
-- current window. (A refused call rolls back, so refused calls don't count.)
create or replace function public._hit(p_key text, p_limit integer, p_window_secs integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_secs) * p_window_secs);
  v_hits integer;
begin
  insert into rate_limits (key, window_start, hits) values (p_key, v_start, 1)
  on conflict (key, window_start) do update set hits = rate_limits.hits + 1
  returning hits into v_hits;
  if v_hits > p_limit then
    raise exception 'Too many requests. Try again in a few minutes.' using errcode = 'P0001';
  end if;
  if random() < 0.02 then
    delete from rate_limits where window_start < now() - interval '1 day';
  end if;
end;
$$;

-- ---------------------------------------------------------------- empty rooms
-- A meetup nobody has added an address to is deleted 5 minutes after it was
-- created. Meetups with at least one person are never touched by this.
create or replace function public._delete_empty_rooms()
returns void
language sql
security definer
set search_path = public
as $$
  delete from sessions s
  where s.created_at < now() - interval '5 minutes'
    and not exists (select 1 from participants p where p.session_id = s.id);
$$;

-- ---------------------------------------------------------------- functions
-- Creates a meetup with a free 4-digit code. Needs a name.
-- Limits: 10 per person per hour, 300 for the whole site per hour.
create or replace function public.create_meetup(p_title text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_ip text := _client_ip();
  v_code text;
  v_id uuid;
begin
  if char_length(v_title) = 0 then
    raise exception 'Give your meetup a name.' using errcode = 'P0001';
  end if;
  if char_length(v_title) > 80 then
    raise exception 'Keep the name under 80 characters.' using errcode = 'P0001';
  end if;
  perform _hit('create:' || v_ip, 10, 3600);
  perform _hit('create:all', 300, 3600);
  perform _delete_empty_rooms();

  -- Meetups with a code expire after 30 days. They are deleted (with their
  -- people) before their code goes back into the pool, so an old code can
  -- never open someone else's newer meetup.
  delete from sessions where code is not null and created_at < now() - interval '30 days';

  for i in 1..40 loop
    v_code := lpad(floor(random() * 10000)::int::text, 4, '0');
    begin
      insert into sessions (title, code) values (v_title, v_code) returning id into v_id;
      return json_build_object('id', v_id, 'code', v_code);
    exception when unique_violation then
      -- taken, pick another
    end;
  end loop;
  raise exception 'Every room code is in use right now. Try again later.' using errcode = 'P0001';
end;
$$;

-- Looks up a meetup by its code. 20 lookups per person and 1,000 for the
-- whole site per 10 minutes, so nobody can walk through all 10,000 codes.
create or replace function public.resolve_code(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_code is null or p_code !~ '^[0-9]{4}$' then
    return null;
  end if;
  perform _hit('code:' || _client_ip(), 20, 600);
  perform _hit('code:all', 1000, 600);
  return (select id from sessions where code = p_code);
end;
$$;

-- Same as before, plus the code.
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
    'code', s.code,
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

-- Same as before, plus 60 additions per person per hour.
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
  perform _hit('add:' || _client_ip(), 60, 3600);
  if not exists (select 1 from sessions where id = p_session) then
    raise exception 'This meetup no longer exists. Empty meetups are removed after 5 minutes, so start a new one.';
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

-- Same as before, plus 60 removals per person per hour.
create or replace function public.remove_participant(p_session uuid, p_participant uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform _hit('remove:' || _client_ip(), 60, 3600);
  delete from participants where id = p_participant and session_id = p_session;
end;
$$;

-- ---------------------------------------------------------------- access
revoke all on function public._client_ip() from public, anon, authenticated;
revoke all on function public._hit(text, integer, integer) from public, anon, authenticated;
revoke all on function public._delete_empty_rooms() from public, anon, authenticated;
revoke all on function public.create_meetup(text) from public;
revoke all on function public.resolve_code(text) from public;
grant execute on function public.create_meetup(text) to anon, authenticated;
grant execute on function public.resolve_code(text) to anon, authenticated;
grant execute on function public.get_session(uuid) to anon, authenticated;
grant execute on function public.add_participant(uuid, text, text, double precision, double precision) to anon, authenticated;

-- The old unlimited, unnamed create function is retired.
revoke execute on function public.create_session(text) from anon, authenticated;

-- ---------------------------------------------------------------- schedule
-- Check for empty meetups every minute with pg_cron. If pg_cron isn't
-- available, they're still cleared whenever someone creates a meetup.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('midwaze-empty-rooms', '* * * * *', 'select public._delete_empty_rooms()');
exception when others then
  raise notice 'pg_cron is not available (%), so empty meetups are cleared when a new one is created.', sqlerrm;
end $$;
