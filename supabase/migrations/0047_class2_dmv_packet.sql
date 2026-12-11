-- 0047: Class 2 (Ch 2 — Signs, Signals, and Roadway Markings): after the quiz, hand out the DMV Questions Packet.
--  Staff-only: shown in Class 2's Teach page (lesson notes) and on the Quiz grades step (lines starting "End of class:").
do $$ begin
  perform set_config('app.seeding', 'on', true);
  insert into unit_notes(unit_seq, body, updated_at)
    select u.seq, coalesce(nullif(n.body, '') || E'\n\n', '') || E'End of class: after the quiz is done, hand out the DMV Questions Packet.', now()
    from curriculum_units u left join unit_notes n on n.unit_seq = u.seq
    where u.class_no = 2 and not u.is_final and coalesce(n.body, '') not like '%DMV Questions Packet%'
    on conflict (unit_seq) do update set body = excluded.body, updated_at = now();
end $$;
