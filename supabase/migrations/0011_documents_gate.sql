-- Required documents (settings.required_documents) are satisfied by the student's checkbox OR a scanned copy.
-- Students can be enrolled without them ("Waiting for documents"), but the green card is blocked until all are in.
-- Anyone issuing it anyway must give a reason; it's saved on the green card and noted on the student's record.

alter table green_cards add column if not exists docs_override text;

create or replace function docs_missing(p_student uuid) returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(r->>'label' order by ord), '{}')
  from students s, jsonb_array_elements(coalesce((select value from settings where key = 'required_documents'), '[]'::jsonb)) with ordinality as e(r, ord)
  where s.id = p_student and s.kind = 'driver_ed' and (is_staff() or auth.uid() is null or s.id in (select my_student_ids()))
    and not case r->>'key'
      when 'birth_cert' then coalesce(s.birth_cert, false)
      when 'contract'   then coalesce(s.contract_signed, false)
      when 'family_10h' then coalesce(s.family_10h, false)
      when 'policy'     then s.policy_signed_at is not null
      else false end
    and not exists (select 1 from student_documents d where d.student_id = s.id and d.doc_key = r->>'key')
$$;

-- for lists: every student still waiting on something
create or replace function docs_waiting() returns table(student_id uuid, missing text[]) language sql stable security definer set search_path = public as $$
  select s.id, docs_missing(s.id) from students s
  where is_staff() and s.kind = 'driver_ed' and s.status not in ('withdrawn') and cardinality(docs_missing(s.id)) > 0
$$;

create or replace function green_card_docs_gate() returns trigger language plpgsql security definer set search_path = public as $$
declare m text[]; who text;
begin
  if new.status <> 'issued' or current_setting('app.importing', true) = 'on' then return new; end if;
  m := docs_missing(new.student_id);
  if cardinality(m) = 0 then new.docs_override := null; return new; end if;
  if coalesce(trim(new.docs_override), '') = '' then
    raise exception 'DOCS_MISSING: Waiting for documents: %. Give a reason to issue the green card anyway.', array_to_string(m, ', ');
  end if;
  select full_name into who from profiles where id = auth.uid();
  insert into lesson_notes(student_id, author_id, body)
    values (new.student_id, auth.uid(), format('Green card %s issued without: %s. Reason: %s (%s)', new.cert_no, array_to_string(m, ', '), trim(new.docs_override), coalesce(who, 'staff')));
  insert into audit_log(actor, table_name, row_id, action, data)
    values (auth.uid(), 'green_cards', new.student_id::text, 'DOCS_OVERRIDE', jsonb_build_object('cert_no', new.cert_no, 'missing', m, 'reason', trim(new.docs_override)));
  return new;
end $$;
drop trigger if exists trg_green_card_docs on green_cards;
create trigger trg_green_card_docs before insert on green_cards for each row execute function green_card_docs_gate();

revoke execute on function docs_missing(uuid), docs_waiting() from public, anon;
grant execute on function docs_missing(uuid), docs_waiting() to authenticated;
revoke execute on function green_card_docs_gate() from public, anon, authenticated;
