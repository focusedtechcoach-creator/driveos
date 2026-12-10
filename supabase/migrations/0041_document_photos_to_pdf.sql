-- 0041: Photos of documents become clean PDFs.
--  * New uploads are converted in the app before saving (cropped to the page, cleaned up like a scan, PDF).
--  * swap_doc_pdf(): an Admin converts an existing photo — the row points at the new PDF and keeps the
--    original photo's path in original_path (the photo itself is never deleted: 5-year state records).
--    Works for graduated (locked) students too, because the document's content doesn't change.
alter table student_documents add column if not exists original_path text, add column if not exists original_mime text;
alter table class_documents  add column if not exists original_path text, add column if not exists original_mime text;
alter table school_documents add column if not exists original_path text, add column if not exists original_mime text;
alter table teach_resources  add column if not exists original_path text, add column if not exists original_mime text;

create or replace function swap_doc_pdf(p_table text, p_id uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare bucket text; cur_path text; cur_mime text;
begin
  if not is_admin() then raise exception 'Only an Admin can convert documents.'; end if;
  bucket := case p_table when 'student_documents' then 'student-docs' when 'class_documents' then 'class-docs'
    when 'school_documents' then 'school-docs' when 'teach_resources' then 'teach-resources' end;
  if bucket is null then raise exception 'Unknown document table.'; end if;
  if p_path !~* '\.pdf$' then raise exception 'The new file must be a PDF.'; end if;
  if not exists (select 1 from storage.objects where bucket_id = bucket and name = p_path) then raise exception 'The PDF has not been uploaded.'; end if;
  execute format('select file_path, mime from %I where id = $1', p_table) into cur_path, cur_mime using p_id;
  if cur_path is null then raise exception 'Document not found.'; end if;
  if coalesce(cur_mime, '') not like 'image/%' then raise exception 'This document is already a PDF.'; end if;
  perform set_config('app.unlocking', 'on', true);
  execute format('update %I set original_path = file_path, original_mime = mime, file_path = $2, mime = ''application/pdf'' where id = $1', p_table) using p_id, p_path;
  insert into audit_log(actor, table_name, row_id, action, data) values (auth.uid(), p_table, p_id::text, 'PHOTO_TO_PDF', jsonb_build_object('from', cur_path, 'to', p_path));
end $$;
revoke all on function swap_doc_pdf(text, uuid, text) from public, anon;
grant execute on function swap_doc_pdf(text, uuid, text) to authenticated;
