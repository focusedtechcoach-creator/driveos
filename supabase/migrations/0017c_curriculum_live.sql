-- 0017c: run once the app code that reads curricula is live.
update curricula set is_default = true where name = 'Standard 15-class' and not exists (select 1 from curricula where is_default);
drop policy if exists co_admin on course_outline;   -- course_outline becomes read-only history
