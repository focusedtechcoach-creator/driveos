-- DriveOS — driving school management. Tables, constraints, indexes.
-- One Supabase project per school; school-specific values live in `settings`.
create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Roles: developer (hidden support), admin (owner + office), instructor (shown as "Teacher"),
-- student, parent. Adult / private-drive students pay in their own login (students.payer = 'student').
create type app_role as enum ('developer', 'admin', 'instructor', 'student', 'parent');

create table profiles (id uuid primary key references auth.users(id) on delete cascade, role app_role not null, full_name text not null,
  email text, phone text, area text, active boolean not null default true, created_at timestamptz not null default now());

create table settings (key text primary key, value jsonb not null, updated_at timestamptz default now());

create table locations (id uuid primary key default gen_random_uuid(), name text not null, code text, address text, active boolean not null default true);

create table instructors (profile_id uuid primary key references profiles(id) on delete cascade, cert_number text, license_active_date date,
  license_expires date, cert_type text not null default 'standard' check (cert_type in ('standard','provisional')), created_at timestamptz default now());

create table vehicles (id uuid primary key default gen_random_uuid(), plate text not null unique, description text, vin text, transponder text,
  dual_control boolean not null default false, passenger_mirror boolean not null default false, student_driver_sign boolean not null default false,
  first_aid_kit boolean not null default false, inspection_current boolean not null default false, insurance_current boolean not null default false,
  instructor_id uuid references profiles(id), active boolean not null default true, created_at timestamptz default now());

create table classes (id uuid primary key default gen_random_uuid(), code text not null, location_id uuid references locations(id),
  instructor_id uuid references profiles(id), instructor_ids uuid[] not null default '{}', course_type text default 'weeknight',
  start_date date, end_date date, meets text, capacity integer not null default 30,
  status text not null default 'upcoming' check (status in ('upcoming','active','completed')),
  dsmv99_sent_at timestamptz, onboarded_at timestamptz, import_ref text, created_at timestamptz default now());

create table course_outline (seq integer primary key, class_no integer not null, label text not null, chapter text,
  has_test boolean not null default true, questions integer not null default 10);

create table class_sessions (id uuid primary key default gen_random_uuid(), class_id uuid not null references classes(id) on delete cascade,
  session_no integer, class_no integer, date date not null, start_time time not null, end_time time not null, topic text,
  taught_by uuid references profiles(id), is_motorcycle boolean not null default false, is_tractor_trailer boolean not null default false);

create table students (id uuid primary key default gen_random_uuid(),
  kind text not null default 'driver_ed' check (kind in ('driver_ed','private')),
  first_name text not null, middle_name text, last_name text not null, dob date, phone text, email text,
  address text, city text, state text default 'NH', zip text, high_school text, class_id uuid references classes(id),
  parent_name text, parent_phone text, parent_email text,
  payer text not null default 'parent' check (payer in ('parent','student')),          -- who pays: parent (minor) or student (adult / private)
  birth_cert boolean not null default false, vision_ok boolean not null default false, glasses boolean not null default false,
  contract_signed boolean not null default false, sign_test boolean not null default false, family_10h boolean not null default false,
  policy_signed_at timestamptz, night_consent boolean not null default false, iep boolean not null default false,
  sms_consent boolean not null default false, show_lesson_details boolean not null default false,
  prior_btw_min integer not null default 0, prior_obs_min integer not null default 0,
  status text not null default 'enrolled' check (status in ('enrolled','incomplete','completed','withdrawn')),
  completed_at timestamptz, locked_at timestamptz,                                       -- locked = graduated, record is read-only
  unlocked_until timestamptz, unlock_reason text,                                         -- short admin correction window
  onboarded_at timestamptz, onboarded_by uuid references profiles(id),
  ghl_contact_id text, notes text, import_ref text, created_at timestamptz default now());

create table student_users (student_id uuid not null references students(id) on delete cascade, profile_id uuid not null references profiles(id) on delete cascade,
  relation text not null check (relation in ('student','parent')), primary key (student_id, profile_id));

create table invites (id uuid primary key default gen_random_uuid(), token uuid not null unique default gen_random_uuid(),
  student_id uuid references students(id) on delete cascade, relation text not null check (relation in ('student','parent')),
  full_name text, email text, phone text, student_name text, created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days', claimed_at timestamptz, profile_id uuid references profiles(id));

create table lessons (id uuid primary key default gen_random_uuid(), kind text not null default 'driver_ed' check (kind in ('driver_ed','private')),
  student_id uuid not null references students(id), observer_id uuid references students(id), instructor_id uuid references profiles(id), instructor_name text,
  vehicle_id uuid references vehicles(id), starts_at timestamptz not null, ends_at timestamptz not null, actual_start timestamptz, actual_end timestamptz,
  pickup text, route text, description text, hour_no text, topics text[] not null default '{}', areas text[] not null default '{}', rating text, misc text,
  status text not null default 'scheduled' check (status in ('scheduled','completed','forfeit','cancelled','excused')),
  cancelled_at timestamptz, cancel_reason text, prepaid boolean not null default false, override_reason text,
  created_by uuid references profiles(id) default auth.uid(), created_at timestamptz default now(),
  check (ends_at > starts_at), check (observer_id is null or observer_id <> student_id), check (instructor_id is not null or instructor_name is not null));

create table lesson_notes (id uuid primary key default gen_random_uuid(), student_id uuid not null references students(id) on delete cascade,
  lesson_id uuid references lessons(id) on delete set null, author_id uuid references profiles(id) default auth.uid(), body text not null, created_at timestamptz default now());

create table open_slots (id uuid primary key default gen_random_uuid(), instructor_id uuid not null references profiles(id) on delete cascade,
  starts_at timestamptz not null, ends_at timestamptz not null, area text, note text,
  status text not null default 'open' check (status in ('open','asked','booked','closed')), created_at timestamptz not null default now(), check (ends_at > starts_at));

create table drive_requests (id uuid primary key default gen_random_uuid(), student_id uuid not null references students(id) on delete cascade,
  kind text not null default 'book' check (kind in ('book','change','cancel')), lesson_id uuid references lessons(id), slot_id uuid references open_slots(id) on delete set null,
  availability text, message text, preferred_instructor_id uuid references profiles(id),
  status text not null default 'open' check (status in ('open','scheduled','declined','closed')),
  requested_by uuid references profiles(id) default auth.uid(), handled_by uuid references profiles(id), claimed_at timestamptz, created_at timestamptz default now());

create table attendance (id uuid primary key default gen_random_uuid(), session_id uuid not null references class_sessions(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade, status text not null check (status in ('present','late','left_early','absent')),
  minutes integer not null default 0, good_cause boolean not null default false, absence_reason text, documentation text, makeup_assignment text, makeup_grade text,
  locked boolean not null default false, recorded_by uuid references profiles(id) default auth.uid(), recorded_at timestamptz default now(), unique (session_id, student_id));

create table chapter_marks (id uuid primary key default gen_random_uuid(), student_id uuid not null references students(id) on delete cascade,
  outline_seq integer not null references course_outline(seq), status text not null check (status in ('present','absent')),
  session_id uuid references class_sessions(id) on delete set null, made_up boolean not null default false, essay_received boolean not null default false,
  essay_words integer, essay_text text, updated_by uuid references profiles(id) default auth.uid(), updated_at timestamptz not null default now(), unique (student_id, outline_seq));

create table grade_items (id uuid primary key default gen_random_uuid(), class_id uuid not null references classes(id) on delete cascade, name text not null,
  kind text not null default 'test' check (kind in ('assignment','quiz','test','final')), max_points numeric not null default 100, sort integer default 0,
  outline_seq integer references course_outline(seq), created_at timestamptz default now());

create table grades (id uuid primary key default gen_random_uuid(), item_id uuid not null references grade_items(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade, points numeric, wrong numeric, is_makeup boolean not null default false, comment text,
  entered_by uuid references profiles(id) default auth.uid(), updated_at timestamptz default now(), unique (item_id, student_id));

create table charges (id uuid primary key default gen_random_uuid(), student_id uuid not null references students(id) on delete cascade,
  kind text not null check (kind in ('deposit','balance','private_drive','forfeit','other')), description text, amount numeric(10,2) not null,
  status text not null default 'due' check (status in ('due','paid','waived')), waived_reason text, lesson_id uuid references lessons(id),
  created_by uuid references profiles(id) default auth.uid(), created_at timestamptz default now());

create table payments (id uuid primary key default gen_random_uuid(), student_id uuid not null references students(id) on delete cascade,
  amount numeric(10,2) not null, fee numeric(10,2) not null default 0, method text not null check (method in ('square','cash','check','venmo','other')),
  reference text, square_payment_id text unique, recorded_by uuid references profiles(id) default auth.uid(), created_at timestamptz default now());

-- Square checkouts started from the app; the webhook turns a completed one into a payment.
create table square_checkouts (id uuid primary key default gen_random_uuid(), student_id uuid not null references students(id) on delete cascade,
  amount numeric(10,2) not null, fee numeric(10,2) not null default 0, description text, square_link_id text, square_order_id text unique, url text,
  status text not null default 'open' check (status in ('open','paid','expired','failed')), created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz not null default now(), paid_at timestamptz);

create table green_cards (id uuid primary key default gen_random_uuid(), student_id uuid not null references students(id) on delete cascade, cert_no text not null unique,
  status text not null default 'issued' check (status in ('issued','voided')), classroom_hours numeric, btw_hours numeric, obs_hours numeric, completed_on date,
  issued_at timestamptz not null default now(), issued_by uuid references profiles(id), printed_at timestamptz, void_reason text, voided_at timestamptz);

create table student_documents (id uuid primary key default gen_random_uuid(), student_id uuid not null references students(id) on delete cascade,
  doc_key text not null, label text, file_path text not null, mime text, drive_file_id text,
  uploaded_by uuid references profiles(id), uploaded_at timestamptz not null default now());

create table class_documents (id uuid primary key default gen_random_uuid(), class_id uuid not null references classes(id) on delete cascade,
  title text not null, file_path text not null, mime text, drive_file_id text, shared_with_students boolean not null default false,
  uploaded_by uuid references profiles(id), uploaded_at timestamptz not null default now(), archived_at timestamptz);

create table messages (id uuid primary key default gen_random_uuid(), student_id uuid references students(id) on delete cascade, recipient_id uuid references profiles(id),
  sender_id uuid not null references profiles(id) default auth.uid(), body text not null, created_at timestamptz default now(), check (student_id is not null or recipient_id is not null));

create table outbox (id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), channel text not null check (channel in ('sms','email')),
  to_address text not null, subject text, body text not null, kind text, invite_id uuid references invites(id) on delete cascade,
  lesson_id uuid references lessons(id) on delete cascade, student_id uuid references students(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed','skipped')),
  send_after timestamptz not null default now(), claimed_at timestamptz, sent_at timestamptz, error text);

create table action_links (token uuid primary key default gen_random_uuid(), kind text not null check (kind in ('forfeit','pay')),
  lesson_id uuid references lessons(id) on delete cascade, student_id uuid not null references students(id) on delete cascade,
  expires_at timestamptz not null, used_at timestamptz, created_at timestamptz not null default now());

create table pay_rates (profile_id uuid primary key references profiles(id) on delete cascade, classroom_hour numeric(8,2) default 0, drive_hour numeric(8,2) default 0,
  observation_hour numeric(8,2) default 0, office_hour numeric(8,2) default 0, private_hour numeric(8,2) not null default 0, updated_at timestamptz default now());
create table pay_items (id uuid primary key default gen_random_uuid(), profile_id uuid not null references profiles(id), date date not null default current_date,
  description text not null, amount numeric(10,2) not null, created_by uuid references profiles(id) default auth.uid(), created_at timestamptz default now());

create table records_exports (id uuid primary key default gen_random_uuid(), scope text not null, ref_id uuid, file_path text, drive_file_id text,
  created_by uuid references profiles(id) default auth.uid(), created_at timestamptz not null default now());

create table audit_log (id bigint generated by default as identity primary key, actor uuid, table_name text, row_id text, action text, data jsonb, at timestamptz default now());

create index on lessons(student_id); create index on lessons(observer_id); create index on lessons(instructor_id, starts_at);
create index on students(class_id); create index on attendance(student_id); create index on messages(student_id);
create index on drive_requests(student_id, status); create index on student_documents(student_id); create index on class_documents(class_id);
create index on green_cards(student_id); create index on charges(student_id); create index on payments(student_id);
create unique index outbox_lesson_kind_to on outbox(lesson_id, kind, to_address) where lesson_id is not null;
create unique index action_links_one on action_links(kind, lesson_id) where lesson_id is not null;
