-- Midwaze: give meetups made before room codes existed a code of their own.
-- Run after 002_codes_and_limits.sql. Safe to run again (only touches
-- meetups that still have no code). Lists every meetup and its code at the end.

do $$
declare
  r record;
  v_code text;
begin
  for r in select id from public.sessions where code is null loop
    loop
      v_code := lpad(floor(random() * 10000)::int::text, 4, '0');
      begin
        update public.sessions set code = v_code where id = r.id;
        exit;
      exception when unique_violation then
        -- taken, pick another
      end;
    end loop;
  end loop;
end $$;

select s.code, s.title, count(p.*) as people, string_agg(p.name, ', ') as names
from public.sessions s
left join public.participants p on p.session_id = s.id
group by s.id
order by s.created_at desc;
