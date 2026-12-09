-- School settings for 603 Driving School (run once on its DriveOS project).
insert into settings(key, value) values
 ('school_name', '"603 Driving School"'), ('staff_prefix', '"603"'), ('school_phone', '"(603) 584-3636"'), ('school_email', '"info@603drivingschool.com"'),
 ('venmo_handle', '"@driving603"'), ('sms_from_number', '"+19789534241"'), ('ghl_location_id', '"1QcM1KozuJSy3oQrufNE"'),
 ('project_url', '"https://pqrmufhmhxhsuoqbmtfw.supabase.co"'),
 ('app_url', '"https://driveos-603.pages.dev/app.html"'),
 ('no_class_dates', '[{"from":"2026-12-24","to":"2027-01-04","label":"Holiday break"}]')
on conflict (key) do update set value = excluded.value, updated_at = now();
insert into locations(name, code, address) values
 ('Portsmouth','P','2456 Lafayette Road Unit 10, Portsmouth, NH 03801'), ('Dover','D','66 Third Street Suite 103, Dover, NH 03820'),
 ('Epping','EP','629 Calef Highway Unit 4, Epping, NH 03042'), ('Exeter','E','92 Portsmouth Avenue Unit 8, Exeter, NH 03833'),
 ('North Hampton','N','200 Lafayette Road Unit 1, North Hampton, NH 03862');
