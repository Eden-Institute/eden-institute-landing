-- ============================================================================
-- Wired quiz v2 GO LIVE (Camila's go tap in Lane 2, 2026-12-09 ~20:00 CT: "Yes, ship it").
-- Every set switches from v1 to v2 at once. One transaction: the partial unique index allows only one active
-- bank per set, so v1 goes inactive before v2 goes active. Sessions already stored keep their own bank_version
-- (the 3 finished families' v1 answers are untouched). The kid bank (g35-kid-v1) stays inactive: it is loaded by
-- version only. Undo = the same two updates the other way round.
-- ============================================================================

begin;

update public.wired_question_banks set active = false
 where version in ('k2-v1', 'g35-v1', 'g68-v1', 'g912-v1', 'teen-v1', 'adult-v1') and active;

update public.wired_question_banks set active = true
 where version in ('k2-v2', 'g35-v2', 'g68-v2', 'g912-v2', 'teen-v2', 'adult-v2');

commit;
