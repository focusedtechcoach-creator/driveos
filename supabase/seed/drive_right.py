# Builds supabase/migrations/0031_drive_right.sql from drive_right_content.py
#   python3 supabase/seed/drive_right.py > supabase/migrations/0031_drive_right.sql
import json, os
here = os.path.dirname(os.path.abspath(__file__))
ns = {}; exec(open(os.path.join(here, 'drive_right_content.py')).read(), ns)
CH, UNIT_REFS = ns['CH'], ns['UNIT_REFS']
q = lambda s: "'" + str(s).replace("'", "''") + "'"
j = lambda v: q(json.dumps(v, ensure_ascii=False)) + '::jsonb'

out = ["""-- 0031: 603 teaches from Drive Right (17 chapters), not the NH Driver's Manual.
--  * manual_sections now holds Drive Right: chapters 1-17 and their lessons (1.1 ...), with book page numbers
--    and teaching points (written for DriveOS, not copied from the book).
--  * The NH manual's 100 draft review questions are removed (none had been approved); the question bank
--    gets Drive Right review questions with draft answers for teachers to approve.
--  * The class schedule is unchanged (Chapter Due Dates sheet); each class is linked to the Drive Right
--    chapter(s) it covers. Class 1 "Signs" = lesson 2.1, Class 2 "Ch 2" = lessons 2.2-2.3.
--    Class 14 "Ch 18" has no Drive Right chapter (the book has 17) and is left unlinked until the school confirms it.
--  * The NH Driver's Manual document is archived (not deleted) from School documents.
select set_config('app.seeding', 'on', true);

alter table question_bank drop constraint if exists question_bank_source_check;
alter table question_bank add constraint question_bank_source_check check (source in ('drive_right', 'manual_s12', 'custom'));
delete from unit_manual_refs;
delete from question_bank where section_id is not null;
alter table manual_sections disable trigger trg_no_delete;
delete from manual_sections where parent_id is not null;
delete from manual_sections;
alter table manual_sections enable trigger trg_no_delete;
"""]
rows = []
for n in sorted(CH):
    title, a, b, lessons = CH[n]
    rows.append(f"({q(n)}, {n}, null, {q(title)}, {a}, {n*100}, '[]'::jsonb)")
    for k, (lt, pg, pts, qs) in enumerate(lessons, 1):
        rows.append(f"({q(f'{n}.{k}')}, {n}, {q(n)}, {q(lt)}, {pg}, {n*100+k}, {j(pts)})")
out.append("insert into manual_sections (id, section_no, parent_id, title, page, sort, points) values\n  " + ",\n  ".join(rows) + ";\n")

qrows = []; no = 0
for n in sorted(CH):
    for k, (lt, pg, pts, qs) in enumerate(CH[n][3], 1):
        for pr, an in qs:
            no += 1
            qrows.append(f"({q(f'{n}.{k}')}, {q(pr)}, {q(an)}, 'needs_review', 'drive_right', {no}, true)")
out.append("insert into question_bank (section_id, prompt, answer, answer_status, source, source_no, active) values\n  " + ",\n  ".join(qrows) + ";\n")

# units of the school's course
def reading(label):
    if label == 'Signs': return 'Traffic signs — taught in class (Drive Right Lesson 2.1, pp. 20–26)'
    if label == 'Ch 18': return 'Not in the Drive Right book (it has 17 chapters) — your instructor will tell you what to read'
    if label.startswith('Ch '):
        n = int(label[3:]); _, a, b, _ = CH[n]; return f'Drive Right Ch {n}, pp. {a}–{b}'
    return None
def title(label):
    if label == 'Signs': return 'Traffic Signs'
    if label == 'Ch 18': return 'Not in the Drive Right book'
    if label.startswith('Ch '): return CH[int(label[3:])][0]
    return None
cases_t = " ".join(f"when {q(l)} then {q(title(l))}" for l in UNIT_REFS if title(l))
cases_r = " ".join(f"when {q(l)} then {q(reading(l))}" for l in UNIT_REFS if reading(l))
out.append(f"""update curriculum_units u set
  title = case u.label {cases_t} else u.title end,
  reading = case u.label {cases_r} else null end
from curriculum_versions v where v.id = u.version_id and v.status = 'legacy';
""")
refrows = [f"({q(l)}, {q(s)})" for l, ss in UNIT_REFS.items() for s in ss]
out.append(f"""insert into unit_manual_refs (unit_seq, section_id)
select u.seq, m.sid from curriculum_units u
join curriculum_versions v on v.id = u.version_id and v.status = 'legacy'
join (values {", ".join(refrows)}) as m(label, sid) on m.label = u.label
on conflict do nothing;

update curricula set name = '603 Course — Drive Right',
  description = 'The school''s 15 classes in the Chapter Due Dates order. Each class covers the Drive Right chapters on the sheet; students read from Drive Right.'
  where is_default;

update school_documents set archived_at = now() where url = 'docs/nh-drivers-manual.pdf' and archived_at is null;
""")
print("\n".join(out))
