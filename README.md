# DriveOS

Driver education management for New Hampshire driving schools: class rosters built on day one, drive scheduling, GoHighLevel text reminders, attendance and grades, state forms (DSMV 99 / 111 / green cards), Square card payments with recorded cash and Venmo, and 5-year locked records.

One codebase, **one Supabase project per school**. Everything school-specific (name, phone, staff prefix, prices, texting number) lives in that school's `settings` table.

## Roles

| Role | Can do |
|---|---|
| Admin (also the office) | Everything, including records, users, settings and graduated-record corrections |
| Teacher | Day-one onboarding, drives for any student with any instructor, attendance, grades, state forms, recording cash/Venmo/check. Sees own classes first, can open others |
| Student | Schedules and cancels their own drives, messages |
| Parent | Payments only |

Adult (18+) and private-drive students are their own payer and get Payments in their login.

## Layout

- `app/`: static front end (deploy as-is to Cloudflare Pages, output directory `app`, no build step)
- `supabase/migrations/`: run in order on a new project
- `supabase/schools/<school>.sql`: that school's settings and locations
- `supabase/functions/`: `manage-users`, `send-texts`, `square-checkout`, `square-webhook`

## Set up a new school

1. Create a Supabase project. Run `supabase/migrations/0001`–`0006` in order.
2. Copy `supabase/schools/603-driving-school.sql`, change the values, and run it. Set `project_url` and `app_url`.
3. Deploy the four edge functions with JWT verification **off** (each one checks sign-in itself).
4. Add secrets in Supabase → Edge Functions → Secrets (never commit them):
   - Texts: `GHL_TOKEN`, `GHL_LOCATION_ID`
   - Square: `SQUARE_ACCESS_TOKEN`, `SQUARE_LOCATION_ID`, `SQUARE_ENV` (`sandbox` or `production`), `SQUARE_WEBHOOK_SIGNATURE_KEY`, `SQUARE_WEBHOOK_URL`
5. In Square, add a webhook subscription for `payment.created` and `payment.updated` pointing to `https://<project>.supabase.co/functions/v1/square-webhook`. Use that exact URL for `SQUARE_WEBHOOK_URL`.
6. Put the project URL and publishable key in `app/config.js`, and the school's logo in `app/logo.png`.
7. Create a Cloudflare Pages project from this repo (output directory `app`).
8. Open the site. The first sign-in screen creates the Developer account (it only appears once).
9. Texts and card payments stay off until an Admin turns them on (`texts_live`, `square_live`).

## Records

- Graduated students' records lock when the green card is issued. An Admin can open a 30-minute correction window with a written reason; it is logged.
- Records and files can't be deleted for 5 years (NH Saf-C 3114.05).
- Admin → Records downloads a student or a whole class as a ZIP compliance packet.
