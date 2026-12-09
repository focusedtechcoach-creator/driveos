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

-- School documents (0021): generic classroom documents every student and parent sees under Documents.
-- The PDFs ship with the app in app/docs/. Safe to re-run: skips titles that already exist.
insert into school_documents (title, description, category, audience, url, sort)
select v.title, v.description, v.category, v.audience, v.url, v.sort from (values
  ('NH Driver''s Manual (DSMV 360, Rev. 11/25)',
   'The official New Hampshire Driver''s Manual — this is the book students read for the course. Each class covers specific sections, listed in the Study guide. The DMV knowledge test is based on this manual: 40 multiple-choice questions in 40 minutes, and the test ends if you miss more than 8. Section 12 has 100 review questions for practice.',
   'Guides', 'all', 'docs/nh-drivers-manual.pdf', 5),
  ('The Parent''s Supervised Driving Program (NH guide)',
   'The state''s official guide for parents teaching a teen to drive. It takes you through 13 driving skills in order, from checks before starting the engine to highway driving and roundabouts, with tips for every practice session. It also has a paper log for the 40 required practice hours. Read the matching section before each practice drive. If you''d rather not use paper, the free RoadReady app can log your hours.',
   'Guides', 'all', 'docs/nh-parents-supervised-driving-program.pdf', 10),
  ('DSMV 509 — 40-hour supervised driving log',
   'NH requires every driver under 18 to practice at least 40 hours with a licensed parent, guardian or adult over 25, on top of driver''s ed. At least 10 of those hours must be at night (from ½ hour after sunset to ½ hour before sunrise). Use this form to write down each practice drive: date, start and end time, day or night hours, and the skill practiced. The parent initials each line. The student and the parent both sign at the bottom, and the student brings it to the DMV when applying for a license.',
   'DMV license forms', 'all', 'docs/dsmv509-40-hour-supervised-driving-log.pdf', 20),
  ('DSMV 38 — Parent or Guardian Authorization Certificate',
   'A DMV form every applicant under 18 needs. A parent or guardian fills in and signs Section 1, which gives permission for the license and confirms the 40 hours of practice driving. Section 2 is only used when an insurance company signs instead of a parent, and Section 3 only applies to applicants who are married or in a civil union. Bring it to the DMV with the other license paperwork.',
   'DMV license forms', 'all', 'docs/dsmv38-parent-guardian-authorization.pdf', 30),
  ('DSMV 634A — What to bring to the DMV (Real ID)',
   'A checklist of what to bring to the DMV for a Real ID license: 1 proof of identity (such as a birth certificate with a raised seal, or a passport), 1 proof of Social Security number, and 2 proofs of NH residency. The name has to match on every document. Applicants under 18 also need the driver''s ed completion certificate (green card), the Parent Authorization Certificate (DSMV 38) and the 40-hour log (DSMV 509).',
   'DMV license forms', 'all', 'docs/dsmv634a-real-id-identity-residency.pdf', 40),
  ('Driver education absence form',
   'Fill this out when a student misses a class. The parent or guardian writes the date, the reason, and signs it. NH rules (Saf-C 311.04) only allow missed classes for good cause, such as illness or a death in the family, and absences can''t total more than 4 hours. The school must keep this form on file. The student also has to turn in a 500-word essay for every chapter missed before the course can be completed. If your student will miss 2 or more classes, call the office first to make arrangements.',
   'School forms', 'all', 'docs/absence-form.pdf', 50),
  ('Late drive permission slip (after 9 PM)',
   'Gives permission for a drive to run after 9 PM, with the student home no later than 10 PM. The parent and the student both sign it and add the class number. Hand it to the instructor before a drive that will run past 9 PM.',
   'School forms', 'all', 'docs/late-drive-permission-slip.pdf', 60),
  ('Numbers to Know (study sheet)',
   'A 42-question fill-in-the-blank review of the numbers every NH driver needs to know: signaling and following distances, where you can''t park or pass, speed limits, alcohol limits, youth operator rules and more. All the answers are in the NH Driver''s Manual. Use it to study for chapter quizzes and the final exam.',
   'Study help', 'students', 'docs/numbers-to-know.pdf', 70)
) as v(title, description, category, audience, url, sort)
where not exists (select 1 from school_documents d where d.title = v.title);
