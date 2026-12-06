-- DriveOS — defaults every NH driving school starts with. School-specific values go in supabase/schools/<school>.sql.
insert into course_outline(seq, class_no, label, chapter, has_test, questions) values
 (1,1,'Signs','Signs',true,10),(2,2,'Ch 2','2',true,10),(3,3,'Ch 1','1',true,10),(4,3,'Ch 3','3',true,10),(5,4,'Ch 5','5',true,10),
 (6,5,'Ch 15','15',true,10),(7,5,'Ch 9','9',true,10),(8,6,'Ch 4','4',true,10),(9,6,'Ch 10','10',true,10),(10,7,'Ch 6','6',true,10),
 (11,8,'Ch 11','11',true,10),(12,8,'Ch 14','14',true,10),(13,9,'Ch 8','8',true,10),(14,10,'Ch 12','12',true,10),(15,11,'Ch 16','16',true,10),
 (16,11,'Ch 17','17',true,10),(17,12,'Ch 13','13',true,10),(18,13,'Ch 7','7',true,10),(19,14,'Review','18',false,0),(20,15,'Final','Final',true,80)
on conflict (seq) do nothing;

insert into settings(key, value) values
 ('forfeit_fee', '130'), ('card_fee_pct', '3'), ('max_requests_per_week', '3'), ('reminder_hours_first', '48'), ('reminder_hours_second', '24'),
 ('license_alert_days', '60'), ('passing_pct', '75'), ('records_retention_years', '5'), ('texts_live', 'false'), ('square_live', 'false'), ('drive_copy_live', 'false'),
 ('adult_age', '18'),
 ('required_documents', '[{"key":"birth_cert","label":"Birth certificate / proof of age"},{"key":"policy","label":"Signed policies"},{"key":"contract","label":"Contract"},{"key":"family_10h","label":"10 hours with family form"},{"key":"consent","label":"Parent / guardian consent form"}]'),
 ('drive_routes', '{"1":["1 - Basic Vehicle Operation"],"2":["2 - LOS & POT"],"3":["3 - Backing Long Distance"],"4":["4 - Perpendicular Parking: Right & Left, Fwd & Rev"],"5":["5 - Review: Any needed areas of lessons 1-4"],"6":["6 - Parallel Parking"],"7":["7 - Intro to Highway","7 - Highway & Traffic Circles","7 - Urban (City) Driving","7 - Urban (City) Driving & Traffic Circles","7 - Review Problem areas of lessons 1-6"],"8":["8 - Urban (City)","8 - Urban (City) Driving & Traffic Circles","8 - Mock DMV & Highway","8 - Review Problem areas of lessons 1-7"],"9":["9 - Mock DMV & Highway","9 - Urban (City)","9 - Overall Review","9 - Review any prior Problem Areas"],"10":["10 - Mock DMV & Highway","10 - Urban (City)","10 - Overall Review"],"7&8":["7&8 - 2HR Drive (Highway, Rural, Circles & Urban)","7&8 - 2HR Drive (Highway & Mock DMV)","7&8 - 2HR Drive (Review ALL problem areas)","7&8 - 2HR Drive (Overall Review)"],"8&9":["8&9 - 2HR Drive (Review all problem areas)","8&9 - 2HR Drive (Overall Review)","8&9 - 2HR Drive (Highway & Mock DMV)"],"9&10":["9&10 - 2HR Drive (Highway, Rural, Circles & Urban)","9&10 - 2HR Drive (Highway & Mock DMV)","9&10 - 2HR Drive (Review ALL problem areas)","9&10 - 2HR Drive (Overall Review)"]}'),
 ('lesson_topics', '["Mirrors & blind spots","Steering control","Speed control","Smooth braking","Lane position","Turns","Intersections & right-of-way","Signals & communication","Following distance","Merging & lane changes","Highway entry/exit","Traffic circles","Parking","Backing","Hazard awareness","School zones & pedestrians"]'),
 ('areas_need_work', '["Mirror checks","Blind-spot checks","Speed control","Braking too late","Full stops","Lane position","Wide/short turns","Right-of-way","Signal use","Following distance","Merging","Lane changes","Traffic circles","Parallel parking","Perpendicular parking","Backing","Confidence / nerves","Scanning ahead"]'),
 ('instructor_ratings', '["Excellent","Good","Fair","Needs improvement","Not ready yet"]'),
 ('misc_activities', '["Gas stop","Vehicle walk-around / controls","DMV route","Pickup/drop-off only","Observation only"]'),
 ('programs', '[{"key":"weeknight","name":"Weeknight","price":945},{"key":"weekend","name":"Weekend","price":995},{"key":"sunday","name":"Sunday Night","price":1045},{"key":"summer","name":"Summer","price":945},{"key":"accelerated","name":"Accelerated","price":1145}]')
on conflict (key) do nothing;

create or replace function kick_send_texts() returns void language plpgsql security definer set search_path = public as $$
begin
  if setting_text('texts_live', 'false') = 'true' and setting_text('project_url') is not null then
    perform net.http_post(url := setting_text('project_url') || '/functions/v1/send-texts', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb);
  end if;
end $$;
revoke execute on function kick_send_texts() from public, anon, authenticated;

select cron.schedule('queue-reminders', '*/5 * * * *', 'select public.queue_reminders()');
select cron.schedule('send-texts-retry', '*/15 * * * *', 'select public.kick_send_texts()');
