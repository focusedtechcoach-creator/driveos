-- 0020_class_schedule: class nights follow how the school actually schedules (603's "Chapter Due Dates" sheet)
--  * settings.no_class_dates: holiday breaks that new class schedules skip ([{from, to, label}], edited in Settings)
--  * class_nights(): the class dates for a start date + meeting weekdays, skipping those breaks
--  * New classes follow the textbook outline (Class 2 = Ch 2, Class 3 = Ch 1 & 3 … Class 14 = Ch 18, Class 15 = Final).
--    "Standard 15-class" stays available but is no longer the default.
--  * Demo classes meet on real weekday patterns (Tue/Wed/Thu weeknights, Sat/Sun weekends) and skip the breaks.

-- 1. No-class dates (each school sets its own in supabase/schools/<school>.sql or Settings)
insert into settings(key, value) values ('no_class_dates', '[]'::jsonb) on conflict (key) do nothing;

create or replace function class_nights(p_start date, p_days int[], p_n int) returns date[]
language plpgsql stable security definer set search_path to 'public' as $$
declare d date := p_start; out date[] := '{}'; br jsonb;
begin
  select value into br from settings where key = 'no_class_dates';
  br := case when jsonb_typeof(br) = 'array' then br else '[]'::jsonb end;
  while coalesce(array_length(out, 1), 0) < p_n and d < p_start + 400 loop
    if extract(dow from d)::int = any(p_days)
       and not exists (select 1 from jsonb_array_elements(br) x
                       where d between (x->>'from')::date and coalesce(x->>'to', x->>'from')::date) then
      out := out || d;
    end if;
    d := d + 1;
  end loop;
  return out;
end $$;
revoke all on function class_nights(date, int[], int) from public, anon;
grant execute on function class_nights(date, int[], int) to authenticated;

-- 2. New classes use the textbook outline
select set_config('app.seeding', 'on', true);
update curricula set is_default = false where is_default;
update curricula set is_default = true,
  description = 'The school''s textbook chapters in the order they are taught (Chapter Due Dates sheet). New classes use this.'
  where id = (select curriculum_id from curriculum_versions where status = 'legacy' order by created_at limit 1);
-- Class 14 is the chapter 18 reading
update curriculum_units set label = 'Ch 18' where label = 'Review' and title = 'Textbook chapter 18';

-- 3. Demo classes: real meeting days, holiday breaks skipped
do $$ declare d text; d0 text; begin
  d := pg_get_functiondef('public.seed_demo(jsonb)'::regprocedure); d0 := d;
  d := replace(d, '''Mon / Wed / Thu · 6–8 PM''', '''Tue / Wed / Thu · 6–8 PM''');
  d := replace(d, 'c1_start + ((i - 1) * 7) / 3,', '(class_nights(c1_start, array[2,3,4], 15))[i],');
  d := replace(d, 'c2_start + ((i - 1) * 7) / 3,', '(class_nights(c2_start, array[2,3,4], 15))[i],');
  d := replace(d, 'c3_start + ((i - 1) * 7) / 2,', '(class_nights(c3_start, array[6,0], 15))[i],');
  d := replace(d, E'  end loop;\n\n  insert into grade_items', E'  end loop;\n  update classes k set start_date = x.mn, end_date = x.mx, code = to_char(x.mn, ''MMDD'') || substr(k.code, 5)\n    from (select class_id, min(date) mn, max(date) mx from class_sessions group by class_id) x where x.class_id = k.id;\n\n  insert into grade_items');
  if d = d0 or d like '%((i - 1) * 7)%' or d not like '%update classes k set start_date%' then raise exception 'seed_demo patch failed'; end if;
  execute d;
end $$;
