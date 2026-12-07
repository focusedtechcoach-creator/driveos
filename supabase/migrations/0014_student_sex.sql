-- Sex (M/F) is a required column on the DMV's DSMV 99 enrollee report.
alter table students add column if not exists sex text check (sex in ('M','F'));
-- while the app is in demo mode, give the sample students a value so the demo form prints full rows
update students set sex = case when random() < .5 then 'M' else 'F' end
 where sex is null and coalesce((select value::text from settings where key = 'demo_mode'), 'false') = 'true';
