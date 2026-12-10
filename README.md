# DriveOS

Driver education management for New Hampshire driving schools: class rosters built on day one, drive scheduling, GoHighLevel text reminders, attendance and grades, state forms (DSMV 99 / 111 / green cards), Square card payments with recorded cash and Venmo, and 5-year locked records.

One codebase, **one Supabase project per school**. Everything school-specific (name, phone, staff prefix, prices, texting number) lives in that school's `settings` table.

## Roles

| Role | Can do |
|---|---|
| Admin | Everything, and also teaches — opens on the teacher view |
| Office | Everything — opens on the office dashboard |
| Teacher | Day-one onboarding, drives for any student with any instructor, attendance, grades, recording cash/Venmo/check. Sees own classes first, can open others. No state forms |
| Student | Schedules and cancels their own drives, messages |
| Parent | Payments only |

Adult (18+) and private-drive students are their own payer and get Payments in their login.

## Layout

- `app/`: static front end (deploy as-is to Cloudflare Pages, output directory `app`, no build step)
- `supabase/migrations/`: run in order on a new project
- `supabase/schools/<school>.sql`: that school's settings and locations
- `supabase/functions/`: `manage-users`, `send-texts`, `square-checkout`, `square-webhook`

## Set up a new school

1. Create a Supabase project. Run `supabase/migrations/0001`–`0014` in order (0009 is two steps — see the file).
2. Copy `supabase/schools/603-driving-school.sql`, change the values, and run it. Set `project_url` and `app_url`.
3. Deploy the edge functions (`manage-users`, `send-texts`, `square-checkout`, `square-webhook`, `demo-data`) with JWT verification **off** (each one checks sign-in itself).
4. Add secrets in Supabase → Edge Functions → Secrets (never commit them):
   - Texts: `GHL_TOKEN`, `GHL_LOCATION_ID`
   - Square: `SQUARE_ACCESS_TOKEN`, `SQUARE_LOCATION_ID`, `SQUARE_ENV` (`sandbox` or `production`), `SQUARE_WEBHOOK_SIGNATURE_KEY`, `SQUARE_WEBHOOK_URL`
5. In Square, add a webhook subscription for `payment.created` and `payment.updated` pointing to `https://<project>.supabase.co/functions/v1/square-webhook`. Use that exact URL for `SQUARE_WEBHOOK_URL`.
6. Put the project URL and publishable key in `app/config.js`, and the school's logo in `app/logo.png`.
7. Create a Cloudflare Pages project from this repo (output directory `app`).
8. Open the site. The first sign-in screen creates the Developer account (it only appears once).
9. Texts and card payments stay off until an Admin turns them on (`texts_live`, `square_live`).

## Demo mode and Go live

A new school starts in **demo mode** (`settings.demo_mode = true`), so the app can be shown with a sample school before real data goes in.

- Settings → Demo mode → **Load demo data** creates 3 classes, 17 students, ~75 drives, payments, documents, and demo logins for every role. Dates are relative to the day it's loaded. Use Users → **Log in as** to see each role.
- Demo texts never go to the sample families (they use fictional 555-01xx numbers). If texting is on, every text goes only to the "demo phone" set in Settings.
- **Go live** (type `GO LIVE`) deletes every demo record, file and demo login, keeps real accounts, settings and locations, and turns demo mode off permanently. From then on the 5-year retention rules apply with no bypass.
- The spreadsheet importer only runs after Go live, so real records never mix with demo data.

## Curriculum (0017)

- **Curriculum** in the menu (and Settings). Admin, Office and Developer edit; teachers view. Every curriculum must cover the whole NH Driver's Manual (DSMV 360, Rev. 11/25) before it can be published; a published version is locked so class records never change ("New version" makes an editable copy).
- Run `0017_curriculum.sql`, then `0017b_curriculum_seed.sql` (manual sections, the manual's 100 review questions, "Standard 15-class"; regenerate with `supabase/seed/manual.py`). Once the app code is live, run `0017c_curriculum_live.sql` so new classes use Standard 15-class.
- Each class has `classes.curriculum_version_id`. Units (`curriculum_units`) share one seq space, so `chapter_marks.outline_seq` and `grade_items.outline_seq` keep working. The old `course_outline` rows are version 1 of "Original course outline"; existing classes and spreadsheet imports stay on it.
- Once a class has attendance or grades, its curriculum can't change. Make-up suggestions only list classes on the same curriculum version.

## Class schedule (0020)

- New classes follow the school's textbook outline by default (603's Chapter Due Dates sheet: Class 2 = Ch 2, Class 3 = Ch 1 & 3 … Class 14 = Ch 18, Class 15 = Final). "Standard 15-class" stays available in the class form and the curriculum builder.
- **Settings → No-class dates** lists holiday breaks. The New class form and a class's "Generate classes" skip them, and the weeks don't count the break. 603's file sets Dec 24 – Jan 4.
- The New class form defaults to Tue / Wed / Thu. With 603's break, a class starting Tue Dec 8 2026 ends Tue Jan 19 2027, the same as the sheet.
- Students see a **Reading due dates** list (class #, chapters, due date) on their home screen, and teachers see what to assign for the next class on class night.

## Records

- State paperwork — DSMV 99, DSMV 111, DSMV 210 green cards and the State records tab — is Admin/Developer only (0035, `is_state_admin()`). Everyone (staff, student, parent) sees each student's paperwork checklist (`student_paperwork()`).

- Graduated students' records lock when the green card is issued. An Admin can open a 30-minute correction window with a written reason; it is logged.
- Records and files can't be deleted for 5 years (NH Saf-C 3114.05).
- Admin → Records downloads a student or a whole class as a ZIP compliance packet.

## State forms

`app/forms/dsmv99.pdf` and `app/forms/dsmv111.pdf` are the NH DMV's own fillable forms (Rev. 3/22). The app fills their fields with pdf-lib (`app/vendor/pdf-lib.min.js`) and opens the result to print, so what is mailed is the official form. DSMV 99 holds 30 students and DSMV 111 holds 33; if there are more, extra copies are added to the same PDF. The copies here have the DMV's edit lock removed (it has no password) so they can be filled. If the DMV issues a new revision, replace the file and check the field names in `print99` / `print111`.

## Square keys

The developer login has a **Square card payments** card at the top of Settings. Paste the access token, location ID and webhook signature key there, and pick Sandbox or Production. Keys are stored encrypted in Supabase Vault (migration 0015). The app can set a key but never read it back; it only shows the last 4 characters. Only the payment edge functions can read the full value. "Test connection" looks up the Square location and charges nothing. Edge Function secrets with the same names still work as a fallback.

## Password reset

"Forgot password?" on the sign-in page sends a Supabase reset email. Use the template in `supabase/email-templates/reset-password.html` (Authentication → Emails → Templates → Reset Password). Its link is `app.html?reset=<token_hash>`, which the app redeems with `verifyOtp` only when the person opens it, so email link-scanners can't use it up and it works on any device. The default Supabase link (`#access_token…&type=recovery`) is also handled. Supabase needs: Site URL and Redirect URLs set to the app's domain, and custom SMTP (the built-in sender only emails project team members).

## School documents (0021)

- Generic documents for every classroom (DMV license forms, school forms, the state's parent guide, study sheets). Run `0021_school_documents.sql`, then the "School documents" block in `supabase/schools/<school>.sql`.
- Students and parents get **Documents** in their menu: each document with a plain-language description, grouped by section. Students also see their class's shared handouts and their instructors' phone numbers (students only, not parents).
- Staff see them under **Documents → School documents**. Admin, Office and Developer upload, edit descriptions, set who can see each one (Students & parents / Students only / Parents only / Staff only) and archive. Teachers view.
- Blank forms ship with the app in `app/docs/` (public, blank state forms). Anything uploaded in the app goes to the private `school-docs` bucket and is only readable by the people the audience allows.

## Drive Right (0031)

- 603 teaches from **Drive Right** (17 chapters, Pearson). It replaces the NH Driver's Manual everywhere: Curriculum, Teach tab lesson plans, Question bank, Study guide and reading due dates. The curriculum is "603 Course — Drive Right".
- `manual_sections` (table name kept) holds Drive Right: chapters `1`–`17` and lessons (`2.1` …) with the book's page numbers and teaching points. The content lives in `supabase/seed/drive_right_content.py`; `python3 supabase/seed/drive_right.py > supabase/migrations/0031_drive_right.sql` rebuilds the migration.
- Teaching points and the ~230 review questions are written for DriveOS (not copied from the book). Answers are drafts until a teacher approves them.
- Class schedule unchanged (Chapter Due Dates sheet): Class 1 Signs = Lesson 2.1, Class 2 = Ch 2 (2.2–2.3), Class 3 = Ch 1 & 3 … Class 13 = Ch 7. Class 14 "Ch 18" has no Drive Right chapter and is unlinked until the school confirms it.
- The book itself is not hosted in the app (it's copyrighted); students read their own copy. The NH manual document was archived, not deleted.

## One curriculum + Study guide (0022) — superseded by 0031

- 603 has **one curriculum**: "603 Course — NH Driver's Manual", the Chapter Due Dates order. Its chapter numbers come from the previous manual edition (Parts 1–18); each chapter is linked to the matching sections of the current manual (DSMV 360, Rev. 11/25), which students read. Chapter 3 (Title & Registration) is a verbal lesson, not in the book. The extra "Standard 15-class" curriculum was removed. Editing still works through "New version".
- **Study** (students): one card per class night in their class's order, all open. Each card has the manual pages to read (links open the PDF at that page), key points, practice questions (tap to reveal, self-scored, best score saved), "Mark as studied", and a "Missed — essay due" flag. Class 15 is a 40-question practice test that stops after 8 missed, like the DMV test.
- **Question bank**: teachers approve the drafted answers to the manual's 100 questions. Students only see approved questions. Staff preview what students see under Curriculum → Student study guide.
- The manual PDF is `app/docs/nh-drivers-manual.pdf` (manual page 1 = PDF page 7).

## Class schedules (0024)

- New classes mirror 603's registration listings. Pick the **program** and the days and times fill in (Weeknight Tue/Wed/Thu 6–8 PM, Sunday 5–7 PM, Weekend Sat/Sun 8–10 AM, Summer Tue/Wed/Thu 8–10 AM), then adjust for the location (e.g. North Hampton Mon/Tue/Wed, afternoons 4–6).
- The app lays out all 15 class dates from the first class. Tap any date for **no class** and the schedule moves one meeting day later; the class keeps those dates ("No class 2/2") and shows them in its meeting line.
- The code is generated the way 603 writes it: MMDD . year digit + location code + program suffix (0104.7N, 0105.7Ex, 1220.6PS, 0123.7DW, 0621.7NSUM). Location codes: N, Ex, P, D, E (Epping).
- Settings → School holidays is a reminder only: dates in a break are outlined when creating a class.

## Opening day form (0027)

- Each class has a private form link (`#/intake/<token>`). On the class's **Day one** tab: **Show QR code** (full screen for the projector), **Text the form** (type cell numbers; texts go from the school's GHL number), **Copy link**.
- Students fill in their own information one question per screen (name, birth date, cell, personal email, high school, address with town/ZIP, house color, second address, parent/guardian, notes, text consent) and e-sign the **electronic device policy**. A review screen must be confirmed before submitting. The class is set by the link.
- A submission creates the student in that class (or updates them if the same name + birth date is already there), queues the student + parent login texts, and marks the record **Needs review**. The teacher taps **Review** when photographing the student's ID/birth certificate and confirms the name and date of birth.
- The link works from 14 days before the first class to 7 days after (always in demo mode), with flood limits.
- **Incomplete documents** bubble: students, parents and staff tap it to see exactly what's missing. The e-signed device policy counts as received.

## Deploying front-end changes

Bump the `?v=` numbers on `styles.css` and `app.js` in `app/app.html` with every change, or browsers and phones keep running the cached old version. `app.html` itself is served `no-cache` (see `app/_headers`).

## Driving availability, Drives tab and School calendar (0029)

- Run `0029_drive_calendar_makeups.sql`.
- **Availability** (menu; was "Open spots"): instructors add each date and time they can drive, as **Book me** (staff book drives into it; students send a request) or **Just ask** (students tap it and their phone opens a text to that instructor). A block stays open for more drives until a drive fills it.
- Class tabs: **Syllabus** (was "Schedule": class #, chapters, dates) and **Drives**: who still needs hours plus a week view of every instructor's availability and booked drives; tap a block to book. The Teach flow's last step shows the same view.
- Students: **Request** shows every instructor's availability for the week (Available → request, 💬 Just ask → text the instructor).
- **School calendar** (staff menu): every class night for the month, colored by classroom with a legend (colors in Settings → Classrooms). Tap a night to open it or **add a make-up student**. Booked make-ups (`makeup_bookings`) appear on that night's Attendance with a Make-up badge, take that night's quiz (graded into their own class's gradebook), see it on their Home screen, and get a reminder text (outbox kind `makeup`).

## Busy-school drive calendar + full-size demo (0030)

- **Book drive** (class Drives tab and the Teach flow's drives step) starts from the student: it lists only the open times that fit that student over the next 3 weeks, best matches first — their class instructors, then instructors near their town or at the same classroom, then everyone else. Days the student already drives are skipped (one drive a day). **Pick another time** opens the regular drive form.
- The week calendar shows **one row per instructor × one column per day** with one-line chips (green open, yellow just ask, blue booked), up to 3 per cell then "+N more". The free part of a partly booked block is shown as open.
- **Mine / My classroom / All** (teachers open on Mine; admin, office and developer on All), a **One instructor** picker, and **Open times only**. Choices are remembered per login on that device.
- Phones show one day at a time with a day strip.
- Run `0030_demo_full_school.sql` and redeploy `demo-data`. Demo loads and resets now build a full-size school (9 demo instructors, 5 classrooms, ~150 students, ~150 upcoming drives, 3 weeks of availability). On a demo that's already loaded, call `demo-data` once with `{"action":"scale"}`.
