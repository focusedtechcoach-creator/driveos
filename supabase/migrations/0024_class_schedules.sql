-- 0024: Classes mirror 603's registration listings
--  * Location codes match the class codes 603 uses: N North Hampton, Ex Exeter, P Portsmouth, D Dover, E Epping.
--  * Class code = MMDD . last digit of year + location code + program suffix (Sunday S, Weekend W, Summer SUM): 0104.7N, 1220.6PS, 0123.7DW, 0621.7NSUM.
--  * Each class keeps its own no-class dates ("No class on 2/2"); the Settings holiday list is only a reminder.
alter table classes add column if not exists no_class_dates date[] not null default '{}';
update locations set code = 'Ex' where name = 'Exeter';
update locations set code = 'E' where name = 'Epping';
