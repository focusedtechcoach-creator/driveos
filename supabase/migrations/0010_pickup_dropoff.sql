-- Pickup and drop-off for every drive. Stored as "Home: 12 Maple St, Stratham, NH 03885" / "School: Exeter High School" / any typed address.
alter table lessons add column if not exists dropoff text;

-- "Home: <address>" or "School: <school>" for a student
create or replace function place_text(p_kind text, s students) returns text language sql stable as $$
  select case p_kind
    when 'home' then case when coalesce(s.address, '') = '' then null else 'Home: ' || concat_ws(', ', s.address, s.city, nullif(trim(concat_ws(' ', s.state, s.zip)), '')) end
    when 'school' then case when coalesce(s.high_school, '') in ('', 'Home School') then null else 'School: ' || s.high_school || coalesce(', ' || s.state, '') end
  end $$;

-- the student app shows both
drop function if exists portal_lessons();
create function portal_lessons() returns table(id uuid, student_id uuid, role text, starts_at timestamptz, ends_at timestamptz, status text, instructor_name text, pickup text, description text, dropoff text)
language sql stable security definer set search_path = public as $$
  select l.id, s.id, case when l.student_id = s.id then 'driver' else 'observer' end, l.starts_at, l.ends_at, l.status,
    coalesce(public_staff_name(p.full_name), l.instructor_name), l.pickup, null::text, l.dropoff
  from lessons l join students s on s.id in (l.student_id, l.observer_id) left join profiles p on p.id = l.instructor_id
  where s.id in (select my_student_ids()) order by l.starts_at $$;
revoke execute on function portal_lessons() from public, anon;
grant execute on function portal_lessons() to authenticated;

-- demo drives get real pickup/drop-off addresses (home → school after school, school → home otherwise)
create or replace function demo_places() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if setting_text('demo_mode', 'false') <> 'true' then return 0; end if;
  perform set_config('app.importing', 'on', true); perform set_config('app.unlocking', 'on', true);
  update lessons l set
    pickup = coalesce(case when l.kind = 'private' or l.pickup ilike 'Home%' then place_text('home', s) else place_text('school', s) end, place_text('home', s), l.pickup),
    dropoff = coalesce(case when l.kind = 'private' then place_text('home', s) when l.pickup ilike 'Home%' then coalesce(place_text('school', s), place_text('home', s)) else place_text('home', s) end, l.dropoff)
  from students s where s.id = l.student_id and (l.dropoff is null or l.pickup not like '%:%');
  get diagnostics n = row_count;
  perform set_config('app.importing', 'off', true); perform set_config('app.unlocking', 'off', true);
  return n;
end $$;
revoke execute on function demo_places(), place_text(text, students) from public, anon, authenticated;

-- new demo drives get the same addresses
create or replace function demo_places_one(p_lesson uuid) returns void language sql security definer set search_path = public as $$
  update lessons l set
    pickup = coalesce(case when l.kind = 'private' or l.pickup ilike 'Home%' then place_text('home', s) else place_text('school', s) end, place_text('home', s), l.pickup),
    dropoff = coalesce(case when l.kind = 'private' then place_text('home', s) when l.pickup ilike 'Home%' then coalesce(place_text('school', s), place_text('home', s)) else place_text('home', s) end, l.dropoff)
  from students s where s.id = l.student_id and l.id = p_lesson $$;
revoke execute on function demo_places_one(uuid) from public, anon, authenticated;
create or replace function demo_add_drive(p_student uuid, p_obs uuid, p_inst uuid, p_veh uuid, p_day date, p_hour numeric, p_min int,
  p_status text, p_kind text default 'driver_ed', p_hour_no int default null, p_pickup text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare tz text := 'America/New_York'; d date := p_day; st timestamptz; en timestamptz; id uuid; tries int := 0;
  routes jsonb := coalesce((select value from settings where key = 'drive_routes'), '{}'::jsonb);
  topics jsonb := coalesce((select value from settings where key = 'lesson_topics'), '[]'::jsonb); rt text; tp text[];
begin
  loop
    st := (d::timestamp + make_interval(mins => (p_hour * 60)::int)) at time zone tz; en := st + make_interval(mins => p_min);
    exit when not exists(select 1 from lessons l where l.status in ('scheduled','completed') and (
        (l.instructor_id = p_inst and tstzrange(l.starts_at, l.ends_at) && tstzrange(st, en))
        or (l.student_id in (p_student, p_obs) or l.observer_id in (p_student, p_obs)) and (l.starts_at at time zone tz)::date = d));
    tries := tries + 1; if tries > 40 then return null; end if;
    d := d + case when p_status = 'completed' then -1 else 1 end;
  end loop;
  if p_status = 'completed' and en > now() then return null; end if;
  if p_hour_no is not null then
    rt := routes -> p_hour_no::text ->> 0;
    select array_agg(t.x) into tp from (select x from jsonb_array_elements_text(topics) e(x) order by md5(e.x || p_student::text || p_hour_no) limit 3) t;
  end if;
  insert into lessons(kind, student_id, observer_id, instructor_id, vehicle_id, starts_at, ends_at, actual_start, actual_end, pickup, route, hour_no, topics,
                      rating, status, created_by, created_at)
  values (p_kind, p_student, p_obs, p_inst, p_veh, st, en, case when p_status = 'completed' then st end, case when p_status = 'completed' then en end,
          coalesce(p_pickup, 'Home'), case when p_status = 'completed' then rt end, p_hour_no::text, case when p_status = 'completed' then coalesce(tp, '{}') else '{}' end,
          case when p_status = 'completed' then (array['Excellent','Good','Good','Fair'])[1 + (abs(hashtext(p_student::text || p_hour_no)) % 4)] end,
          p_status, p_inst, least(now(), st - interval '5 days'))
  returning lessons.id into id;
  perform demo_places_one(id);
  return id;
end $$;
revoke execute on function demo_add_drive(uuid, uuid, uuid, uuid, date, numeric, int, text, text, int, text) from public, anon, authenticated;
select demo_places();
