-- Midwaze: shortlist places and vote on them.
-- Paste into Supabase > SQL Editor and click Run, after 002 and 003.
-- Safe to run again. Until it runs, the app simply hides voting.

create table if not exists public.votes (
  session_id uuid not null references public.sessions(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  place_id text not null check (char_length(place_id) between 1 and 120),
  -- What the place is (name, where it is, what kind), so a pick stays on the
  -- shortlist even when it drops out of the current search.
  place jsonb not null check (octet_length(place::text) < 2000),
  created_at timestamptz not null default now(),
  primary key (participant_id, place_id)
);

create index if not exists votes_session_idx on public.votes (session_id, created_at);

alter table public.votes enable row level security;
revoke all on public.votes from anon, authenticated;

-- Votes for a place if you haven't yet, takes your vote back if you have.
-- Returns true when you now have a vote on it.
create or replace function public.toggle_vote(p_session uuid, p_participant uuid, p_place_id text, p_place jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from participants where id = p_participant and session_id = p_session) then
    raise exception 'Add your address to this meetup to vote.';
  end if;
  delete from votes where participant_id = p_participant and place_id = p_place_id;
  if found then
    return false;
  end if;
  if (select count(distinct place_id) from votes where session_id = p_session) >= 30 then
    raise exception 'The shortlist is full (30 places).';
  end if;
  insert into votes (session_id, participant_id, place_id, place)
  values (p_session, p_participant, p_place_id, p_place);
  return true;
end;
$$;

-- Same as before, plus the votes.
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
      '[]'::json),
    'votes', coalesce(
      (select json_agg(json_build_object(
          'participant_id', v.participant_id, 'place_id', v.place_id,
          'place', v.place, 'created_at', v.created_at
        ) order by v.created_at)
       from votes v where v.session_id = s.id),
      '[]'::json)
  )
  from sessions s
  where s.id = p_session;
$$;

revoke all on function public.toggle_vote(uuid, uuid, text, jsonb) from public;
grant execute on function public.toggle_vote(uuid, uuid, text, jsonb) to anon, authenticated;
grant execute on function public.get_session(uuid) to anon, authenticated;
